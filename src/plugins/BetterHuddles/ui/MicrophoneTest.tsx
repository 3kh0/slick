import { micConstraints } from '../media/voiceFocus.ts';
import type { ControlError } from './Controls.tsx';

export function MicrophoneTest({
  preview,
  input,
  output,
  report,
}: {
  preview: React.RefObject<MediaStream | null>;
  input: string;
  output: string;
  report: ControlError;
}) {
  const [testing, setTesting] = React.useState(false);
  const [status, setStatus] = React.useState('');
  React.useEffect(() => {
    if (!testing) return;
    let cancelled = false;
    let owned: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let audio: HTMLAudioElement | undefined;
    const release = () => owned?.getTracks().forEach((track) => track.stop());
    const fail = (error: unknown) => {
      if (cancelled) return;
      setTesting(false);
      report("Couldn't test your microphone", error);
    };
    const play = async (clip: Blob) => {
      release();
      if (!clip.size) throw new Error('No audio recorded.');
      setStatus('Playing back…');
      audio = new Audio(URL.createObjectURL(clip));
      audio.addEventListener('ended', () => {
        if (!cancelled) setTesting(false);
      });
      audio.addEventListener('error', () => fail(new Error('Could not play the recording.')));
      if (output !== 'default' && typeof audio.setSinkId === 'function') await audio.setSinkId(output);
      if (!cancelled) await audio.play();
    };
    const record = async () => {
      setStatus('Starting…');
      const stream =
        preview.current ??
        (owned = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(input, 'browser'), video: false }));
      if (cancelled) return release();
      const capture = new MediaRecorder(stream);
      recorder = capture;
      const chunks: Blob[] = [];
      capture.addEventListener('dataavailable', ({ data }) => {
        if (data.size) chunks.push(data);
      });
      capture.addEventListener('error', () => fail(new Error('Audio recording failed.')));
      capture.addEventListener('stop', () => {
        if (!cancelled) void play(new Blob(chunks, { type: capture.mimeType })).catch(fail);
      });
      capture.start();
      setStatus('Recording…');
      timer = setTimeout(() => {
        if (capture.state !== 'inactive') capture.stop();
      }, 4000);
    };
    void record().catch(fail);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      release();
      if (audio) {
        audio.pause();
        URL.revokeObjectURL(audio.src);
      }
    };
  }, [testing, input, output, preview, report]);
  return (
    <button type="button" className="c-button c-button--outline c-button--small" onClick={() => setTesting(!testing)}>
      {testing ? `${status} Stop` : 'Test microphone'}
    </button>
  );
}
