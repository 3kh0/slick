#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <Carbon/Carbon.h>
#import <AppKit/AppKit.h>
#include <node_api.h>
#include <unistd.h>

// Chromium owns the picker and video. Keep only the filter selected for this request.
@interface HuddleCapture : NSObject <SCContentSharingPickerObserver, SCStreamOutput, SCStreamDelegate>
@property SCContentFilter *selection;
@property SCStream *audio;
@property napi_threadsafe_function output;
@property BOOL accepted;
@property AudioObjectID tap;
@property AudioObjectID device;
@property AudioDeviceIOProcID proc;
@end

static HuddleCapture *capture;

static void deliver(napi_env env, napi_value callback, void *context, void *data) {
    NSData *pcm = CFBridgingRelease(data);
    if (!env || !callback) return;
    napi_value global, bytes;
    napi_get_undefined(env, &global);
    napi_create_buffer_copy(env, pcm.length, pcm.bytes, NULL, &bytes);
    napi_call_function(env, global, callback, 1, &bytes, NULL);
}

static void sendSamples(napi_threadsafe_function output, NSData *bytes) {
    void *data = (__bridge_retained void *)bytes;
    if (napi_call_threadsafe_function(output, data, napi_tsfn_nonblocking) != napi_ok)
        CFRelease(data);
}

static AudioObjectID audioProcess(pid_t pid) {
    AudioObjectPropertyAddress key = {kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
    AudioObjectID process = 0;
    UInt32 size = sizeof(process);
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &key, sizeof(pid), &pid, &size, &process)) return 0;
    return process;
}

@implementation HuddleCapture
// Electron plays the call in a separate audio service, outside excludesCurrentProcessAudio.
- (double)startDisplayAudio:(pid_t)helper {
    AudioObjectID service = audioProcess(helper);
    if (!service) return 0;
    NSMutableArray *excluded = [NSMutableArray arrayWithObject:@(service)];
    AudioObjectID main = audioProcess(getpid());
    if (main && main != service) [excluded addObject:@(main)];
    CATapDescription *desc = [[CATapDescription alloc] initMonoGlobalTapButExcludeProcesses:excluded];
    desc.privateTap = YES;
    desc.name = @"Slick screen share";
    if (AudioHardwareCreateProcessTap(desc, &_tap)) return 0;
    NSDictionary *options = @{
        @kAudioAggregateDeviceUIDKey: NSUUID.UUID.UUIDString,
        @kAudioAggregateDeviceNameKey: desc.name,
        @kAudioAggregateDeviceIsPrivateKey: @YES,
        @kAudioAggregateDeviceTapAutoStartKey: @YES,
        @kAudioAggregateDeviceTapListKey: @[@{ @kAudioSubTapUIDKey: desc.UUID.UUIDString }]
    };
    if (AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)options, &_device)) return 0;
    AudioObjectPropertyAddress format = {kAudioDevicePropertyStreamFormat, kAudioObjectPropertyScopeInput, kAudioObjectPropertyElementMain};
    AudioStreamBasicDescription asbd = {0};
    UInt32 size = sizeof(asbd);
    if (AudioObjectGetPropertyData(_device, &format, 0, NULL, &size, &asbd) ||
        asbd.mChannelsPerFrame != 1 || asbd.mBitsPerChannel != 32 || !(asbd.mFormatFlags & kAudioFormatFlagIsFloat) ||
        asbd.mSampleRate <= 0) return 0;
    napi_threadsafe_function output = _output;
    if (AudioDeviceCreateIOProcIDWithBlock(&_proc, _device, NULL,
        ^(const AudioTimeStamp *time, const AudioBufferList *input, const AudioTimeStamp *inTime,
          AudioBufferList *out, const AudioTimeStamp *outTime) {
            if (!input || input->mNumberBuffers != 1) return;
            AudioBuffer b = input->mBuffers[0];
            if (b.mData && b.mDataByteSize && b.mNumberChannels == 1)
                sendSamples(output, [[NSData alloc] initWithBytes:b.mData length:b.mDataByteSize]);
        })) return 0;
    if (AudioDeviceStart(_device, _proc)) return 0;
    return asbd.mSampleRate;
}
- (double)startWindowAudio:(SCContentFilter *)filter {
    for (SCWindow *window in filter.includedWindows)
        if (window.owningApplication.processID == getpid()) return 0;
    for (SCRunningApplication *app in filter.includedApplications)
        if (app.processID == getpid()) return 0;
    SCStreamConfiguration *config = [SCStreamConfiguration new];
    config.capturesAudio = YES;
    config.excludesCurrentProcessAudio = YES;
    config.sampleRate = 48000;
    config.channelCount = 1;
    config.width = 16;
    config.height = 16;
    config.minimumFrameInterval = CMTimeMake(1, 1);
    SCStream *stream = [[SCStream alloc] initWithFilter:filter configuration:config delegate:self];
    if (![stream addStreamOutput:self type:SCStreamOutputTypeAudio sampleHandlerQueue:dispatch_queue_create("slick.huddle.audio", NULL) error:nil]) return 0;
    _audio = stream;
    [stream startCaptureWithCompletionHandler:^(NSError *error) {
        if (error) [self stopAudio];
    }];
    return config.sampleRate;
}
- (void)stopAudio {
    @synchronized(self) {
        if (_proc) {
            AudioDeviceStop(_device, _proc);
            AudioDeviceDestroyIOProcID(_device, _proc);
            _proc = NULL;
        }
        if (_device) AudioHardwareDestroyAggregateDevice(_device);
        if (_tap) AudioHardwareDestroyProcessTap(_tap);
        _device = _tap = 0;
        [_audio stopCaptureWithCompletionHandler:nil];
        _audio = nil;
        if (_output) napi_release_threadsafe_function(_output, napi_tsfn_abort);
        _output = NULL;
    }
}
- (void)contentSharingPicker:(SCContentSharingPicker *)picker didUpdateWithFilter:(SCContentFilter *)filter forStream:(SCStream *)stream {
    @synchronized(self) {
        if (_selection || _accepted || stream) {
            [self stopAudio];
            _selection = nil;
            _accepted = YES;
        } else {
            _selection = filter;
        }
    }
}
- (void)contentSharingPicker:(SCContentSharingPicker *)picker didCancelForStream:(SCStream *)stream {}
- (void)contentSharingPickerStartDidFailWithError:(NSError *)error {}
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    [self stopAudio];
}
- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)sample ofType:(SCStreamOutputType)type {
    if (type != SCStreamOutputTypeAudio || !CMSampleBufferDataIsReady(sample)) return;
    const AudioStreamBasicDescription *format = CMAudioFormatDescriptionGetStreamBasicDescription(CMSampleBufferGetFormatDescription(sample));
    if (!format || format->mSampleRate != 48000 || format->mChannelsPerFrame != 1 ||
        !(format->mFormatFlags & kAudioFormatFlagIsFloat) || format->mBitsPerChannel != 32) return;
    CMBlockBufferRef buffer = CMSampleBufferGetDataBuffer(sample);
    if (!buffer) return;
    size_t length = CMBlockBufferGetDataLength(buffer);
    if (!length || length > 48000 * sizeof(float)) return;
    NSMutableData *bytes = [NSMutableData dataWithLength:length];
    if (CMBlockBufferCopyDataBytes(buffer, 0, length, bytes.mutableBytes)) return;
    @synchronized(self) {
        if (!_output || stream != _audio) return;
        sendSamples(_output, bytes);
    }
}
@end

static napi_value end(napi_env env, napi_callback_info info) {
    if (capture) {
        [SCContentSharingPicker.sharedPicker removeObserver:capture];
        [capture stopAudio];
        capture = nil;
    }
    return NULL;
}
static napi_value watch(napi_env env, napi_callback_info info) {
    end(env, info);
    capture = [HuddleCapture new];
    [SCContentSharingPicker.sharedPicker addObserver:capture];
    return NULL;
}
static napi_value source(napi_env env, napi_callback_info info) {
    SCContentFilter *filter = capture.selection;
    if (!filter) return NULL;
    CGRect bounds = filter.contentRect;
    NSString *kind = @"window";
    if (filter.style == SCShareableContentStyleDisplay && filter.includedDisplays.count == 1) {
        bounds = filter.includedDisplays.firstObject.frame;
        kind = @"screen";
    } else if (filter.style == SCShareableContentStyleWindow && filter.includedWindows.count == 1) {
        SCWindow *window = filter.includedWindows.firstObject;
        bounds = window.frame;
        CFArrayRef windows = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, window.windowID);
        NSDictionary *item = [CFBridgingRelease(windows) firstObject];
        if (item) CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)item[(id)kCGWindowBounds], &bounds);
    } else if (filter.style != SCShareableContentStyleApplication) {
        return NULL;
    }
    napi_value value, array;
    napi_create_array_with_length(env, 5, &array);
    napi_create_string_utf8(env, kind.UTF8String, NAPI_AUTO_LENGTH, &value);
    napi_set_element(env, array, 0, value);
    double rect[] = {bounds.origin.x, bounds.origin.y, bounds.size.width, bounds.size.height};
    for (int i=0; i<4; ++i) {
        napi_create_double(env, rect[i], &value);
        napi_set_element(env, array, i+1, value);
    }
    return array;
}
static napi_value start(napi_env env, napi_callback_info info) {
    napi_value argv[2], label, rate;
    size_t count = 2;
    napi_get_cb_info(env, info, &count, argv, NULL, NULL);
    HuddleCapture *owner = capture;
    @synchronized(owner) {
        SCContentFilter *filter = owner.selection;
        if (!filter || owner.accepted || !count) return NULL;
        owner.accepted = YES;
        napi_create_string_utf8(env, "Huddle audio", NAPI_AUTO_LENGTH, &label);
        napi_threadsafe_function output;
        if (napi_create_threadsafe_function(env, argv[0], NULL, label, 8, 1, NULL, NULL, NULL, deliver, &output) != napi_ok) return NULL;
        owner.output = output;
        double hz = 0;
        if (filter.style == SCShareableContentStyleDisplay) {
            int32_t pid = 0;
            if (count == 2 && napi_get_value_int32(env, argv[1], &pid) == napi_ok && pid > 0)
                hz = [owner startDisplayAudio:pid];
        } else {
            hz = [owner startWindowAudio:filter];
        }
        if (!hz) {
            [owner stopAudio];
            return NULL;
        }
        napi_create_double(env, hz, &rate);
    }
    return rate;
}

// Electron #53889: macOS 27 activates the app even for nonactivating panels.
@interface NSWindow (HuddlePanel)
- (void)_setPreventsActivation:(BOOL)flag;
@end

static napi_value preventPipActivation(napi_env env, napi_callback_info info) {
    napi_value handle;
    size_t count = 1, length;
    void *bytes;
    napi_get_cb_info(env, info, &count, &handle, NULL, NULL);
    if (count != 1 || napi_get_buffer_info(env, handle, &bytes, &length) != napi_ok ||
        length != sizeof(void *)) return NULL;
    if (@available(macOS 27.0, *)) {
        NSView *view = (__bridge NSView *)*(void **)bytes;
        NSWindow *window = view.window;
        if ((window.styleMask & NSWindowStyleMaskNonactivatingPanel) &&
            [window respondsToSelector:@selector(_setPreventsActivation:)])
            [window _setPreventsActivation:YES];
    }
    return NULL;
}

static napi_value muteShortcutHeld(napi_env env, napi_callback_info info) {
    napi_value args[2], result;
    size_t count = 2;
    bool space, option;
    napi_get_cb_info(env, info, &count, args, NULL, NULL);
    if (count != 2 || napi_get_value_bool(env, args[0], &space) != napi_ok ||
        napi_get_value_bool(env, args[1], &option) != napi_ok) return NULL;
    CGEventSourceStateID source = kCGEventSourceStateCombinedSessionState;
    CGEventFlags required = kCGEventFlagMaskShift | (option ? kCGEventFlagMaskAlternate : kCGEventFlagMaskCommand);
    bool down = (CGEventSourceFlagsState(source) & required) == required &&
        CGEventSourceKeyState(source, space ? kVK_Space : kVK_ANSI_M);
    napi_get_boolean(env, down, &result);
    return result;
}
NAPI_MODULE_INIT() {
    napi_property_descriptor methods[] = {
        {.utf8name="watch", .method=watch},
        {.utf8name="source", .method=source},
        {.utf8name="start", .method=start},
        {.utf8name="end", .method=end},
        {.utf8name="preventPipActivation", .method=preventPipActivation},
        {.utf8name="muteShortcutHeld", .method=muteShortcutHeld}
    };
    napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods);
    return exports;
}
