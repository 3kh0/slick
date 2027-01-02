#include <X11/XKBlib.h>
#include <X11/keysym.h>
#include <gio/gio.h>
#include <gio/gdesktopappinfo.h>
#include <glib-unix.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PORTAL "org.freedesktop.portal.Desktop"
#define DESKTOP "/org/freedesktop/portal/desktop"
#define SHORTCUTS "org.freedesktop.portal.GlobalShortcuts"

static const char *trigger;
static const char *shortcut;
static char *session;
static char *request;

static gboolean pressed;

static void emit_key(gboolean down) {
    if (pressed == down) return;
    pressed = down;
    printf("%s %" G_GINT64_FORMAT "\n", down ? "down" : "up", g_get_monotonic_time() / 1000);
}

static int grab_error(Display *display, XErrorEvent *event) {
    exit(1);
}

static gboolean read_keys(int fd, GIOCondition condition, gpointer data) {
    Display *display = data;
    static gboolean waiting_release;
    while (XPending(display)) {
        XEvent event;
        XNextEvent(display, &event);
        if (event.type != KeyPress && event.type != KeyRelease) continue;
        KeySym key = XkbKeycodeToKeysym(display, event.xkey.keycode, 0, 0);
        if (key == (g_str_has_suffix(trigger, "space") ? XK_space : XK_m)) {
            if (event.type == KeyRelease) waiting_release = FALSE;
            if (!waiting_release) emit_key(event.type == KeyPress);
        } else if (event.type == KeyRelease &&
                 (key == XK_Shift_L || key == XK_Shift_R ||
                  (trigger[0] == 'A' ? key == XK_Alt_L || key == XK_Alt_R
                                     : key == XK_Control_L || key == XK_Control_R))) {
            // The passive grab can keep repeating until the primary key is released.
            waiting_release = TRUE;
            emit_key(FALSE);
        }
    }
    return G_SOURCE_CONTINUE;
}

static void grab_keys(void) {
    Display *display = XOpenDisplay(NULL);
    if (!display) exit(1);
    Bool supported;
    if (!XkbSetDetectableAutoRepeat(display, True, &supported) || !supported) exit(1);
    KeyCode key = XKeysymToKeycode(display, g_str_has_suffix(trigger, "space") ? XK_space : XK_m);
    if (!key) exit(1);
    unsigned mask = ShiftMask | (trigger[0] == 'A' ? Mod1Mask : ControlMask);
    unsigned num = XkbKeysymToModifiers(display, XK_Num_Lock);
    unsigned locks[] = {0, LockMask, num, LockMask | num};
    XSetErrorHandler(grab_error);
    for (int i = 0; i < ScreenCount(display); ++i)
        for (unsigned j = 0; j < G_N_ELEMENTS(locks); ++j)
            XGrabKey(display, key, mask | locks[j], RootWindow(display, i), False, GrabModeAsync, GrabModeAsync);
    XSync(display, False);
    puts("ready");
    g_unix_fd_add(ConnectionNumber(display), G_IO_IN, read_keys, display);
    read_keys(0, 0, display);
}

static void call(GDBusConnection *bus, const char *method, GVariant *args) {
    g_autoptr(GVariant) reply = g_dbus_connection_call_sync(bus, PORTAL, DESKTOP, SHORTCUTS,
        method, args, G_VARIANT_TYPE("(o)"), G_DBUS_CALL_FLAGS_NONE, 10000, NULL, NULL);
    if (!reply) exit(1);
    g_free(request);
    g_variant_get(reply, "(o)", &request);
}

static gboolean bound(GVariant *list) {
    if (!list) return FALSE;
    GVariantIter iter;
    const char *id;
    GVariant *props;
    g_variant_iter_init(&iter, list);
    while (g_variant_iter_next(&iter, "(&s@a{sv})", &id, &props)) {
        const char *label = NULL;
        gboolean match = g_str_equal(id, shortcut) &&
            g_variant_lookup(props, "trigger_description", "&s", &label) && *label;
        if (match) {
            static char *current;
            if (g_strcmp0(current, label)) {
                if (pressed) {
                    pressed = FALSE;
                    puts("cancel");
                }
                g_free(current);
                current = g_strdup(label);
                printf("ready %.*s\n", (int)strcspn(label, "\r\n"), label);
            }
        }
        g_variant_unref(props);
        if (match) return TRUE;
    }
    return FALSE;
}

static void response(GDBusConnection *bus, const char *sender, const char *path, const char *interface,
                     const char *signal, GVariant *args, gpointer data) {
    if (g_strcmp0(path, request)) return;
    guint code;
    g_autoptr(GVariant) result = NULL;
    g_variant_get(args, "(u@a{sv})", &code, &result);
    if (code != 0) exit(1);
    if (!session) {
        if (!g_variant_lookup(result, "session_handle", "s", &session)) exit(1);
        call(bus, "ListShortcuts", g_variant_new("(oa{sv})", session, NULL));
        return;
    }
    g_autoptr(GVariant) list = g_variant_lookup_value(result, "shortcuts", G_VARIANT_TYPE("a(sa{sv})"));
    if (bound(list)) return;
    static gboolean attempted;
    if (attempted) exit(1);
    attempted = TRUE;
    GVariantBuilder keys;
    g_variant_builder_init(&keys, G_VARIANT_TYPE("a(sa{sv})"));
    GVariantBuilder properties;
    g_variant_builder_init(&properties, G_VARIANT_TYPE_VARDICT);
    g_variant_builder_add(&properties, "{sv}", "description", g_variant_new_string("Mute or hold to talk in a Slick huddle"));
    g_variant_builder_add(&properties, "{sv}", "preferred_trigger", g_variant_new_string(trigger));
    g_variant_builder_add(&keys, "(sa{sv})", shortcut, &properties);
    call(bus, "BindShortcuts", g_variant_new("(oa(sa{sv})sa{sv})", session, &keys, "", NULL));
}

static void changed(GDBusConnection *bus, const char *sender, const char *path, const char *interface,
                    const char *signal, GVariant *args, gpointer data) {
    if (!session) return;
    if (g_str_equal(signal, "Closed")) {
        if (g_str_equal(path, session)) exit(1);
        return;
    }
    const char *handle;
    g_variant_get_child(args, 0, "&o", &handle);
    if (!g_str_equal(handle, session)) return;
    if (g_str_equal(signal, "ShortcutsChanged")) {
        g_autoptr(GVariant) list = g_variant_get_child_value(args, 1);
        if (!bound(list)) exit(1);
    } else if (g_str_equal(signal, "Activated") || g_str_equal(signal, "Deactivated")) {
        const char *id;
        g_variant_get_child(args, 1, "&s", &id);
        if (g_str_equal(id, shortcut)) emit_key(g_str_equal(signal, "Activated"));
    }
}

static void disappeared(GDBusConnection *bus, const char *name, gpointer data) {
    exit(1);
}

static void portal(void) {
    GDBusConnection *bus = g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL);
    if (!bus) exit(1);
    if (!g_getenv("FLATPAK_ID")) {
        g_autoptr(GDesktopAppInfo) installed = g_desktop_app_info_new("dev.slick.byoe.desktop");
        g_autoptr(GDesktopAppInfo) package = g_desktop_app_info_new("slick.desktop");
        const char *app = installed ? "dev.slick.byoe" : package ? "slick" : "dev.slick.Slick";
        g_autoptr(GVariant) registration = g_dbus_connection_call_sync(bus, PORTAL, DESKTOP,
            "org.freedesktop.host.portal.Registry", "Register", g_variant_new("(sa{sv})", app, NULL),
            NULL, 0, 5000, NULL, NULL);
    }
    g_dbus_connection_signal_subscribe(bus, PORTAL, "org.freedesktop.portal.Request", "Response",
        NULL, NULL, 0, response, NULL, NULL);
    g_dbus_connection_signal_subscribe(bus, PORTAL, "org.freedesktop.portal.Session", "Closed",
        NULL, NULL, 0, changed, NULL, NULL);
    g_dbus_connection_signal_subscribe(bus, PORTAL, SHORTCUTS, NULL, DESKTOP, NULL, 0, changed, NULL, NULL);
    call(bus, "CreateSession", g_variant_new("(@a{sv})", g_variant_new_parsed(
        "{'session_handle_token': <'slick_huddle'>}")));
    g_bus_watch_name_on_connection(bus, PORTAL, 0, NULL, disappeared, NULL, NULL);
}

static gboolean parent_closed(int fd, GIOCondition condition, gpointer data) {
    exit(0);
}

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    shortcut = argv[2];
    if (!strcmp(shortcut, "slick_ctrl_shift_space")) trigger = "CTRL+SHIFT+space";
    else if (!strcmp(shortcut, "slick_ctrl_shift_m")) trigger = "CTRL+SHIFT+m";
    else if (!strcmp(shortcut, "slick_alt_shift_m")) trigger = "ALT+SHIFT+m";
    else return 1;
    setbuf(stdout, NULL);
    g_unix_fd_add(0, G_IO_HUP | G_IO_ERR, parent_closed, NULL);
    if (!strcmp(argv[1], "x11")) grab_keys();
    else if (!strcmp(argv[1], "wayland")) portal();
    else return 1;
    g_main_loop_run(g_main_loop_new(NULL, FALSE));
}
