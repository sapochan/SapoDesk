// Cria capacidade de ponteiro apenas no socket privado do Sway descartável.
// Aceita apenas coordenadas e o botão primário pela FIFO da própria réplica.
#include <stdio.h>
#include <time.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <wayland-client.h>

static const struct wl_message events[] = {
  { "motion", "uff", NULL }, { "motion_absolute", "uuuuu", NULL },
  { "button", "uuu", NULL }, { "axis", "uuf", NULL }, { "frame", "", NULL }
};
static const struct wl_interface pointer = { "zwlr_virtual_pointer_v1", 1, 5, events, 0, NULL };
static const struct wl_interface *types[] = { &wl_seat_interface, &pointer };
static const struct wl_message messages[] = { { "create_virtual_pointer", "?on", types } };
static const struct wl_interface manager = { "zwlr_virtual_pointer_manager_v1", 1, 1, messages, 0, NULL };
static struct wl_proxy *seat_pointer;
static void attach(void *ctx, struct wl_registry *reg, uint32_t name, const char *type, uint32_t v) {
  if (strcmp(type, manager.name)) return;
  struct wl_proxy *proxy = wl_registry_bind(reg, name, &manager, 1);
  seat_pointer = wl_proxy_marshal_flags(proxy, 0, &pointer, 1, 0, NULL, NULL);
}
static void removed(void *ctx, struct wl_registry *reg, uint32_t name) {}
int main(void) {
  const char *socket = getenv("WAYLAND_DISPLAY");
  if (!socket || strncmp(socket,"wayland-",8) || !getenv("SAPO_PRIVATE_SEAT")) return 1;
  struct wl_display *d = wl_display_connect(NULL);
  if (!d) return 2;
  struct wl_registry *registry = wl_display_get_registry(d);
  const struct wl_registry_listener listener = { attach, removed };
  wl_registry_add_listener(registry, &listener, NULL);
  if (wl_display_roundtrip(d) < 0 || !seat_pointer) return 3;
  wl_display_flush(d);
  FILE *in = fopen("gestures", "r+");
  if (!in) return 4;
  unsigned x, y;
  while (fscanf(in,"%u %u",&x,&y) == 2) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC,&now);
    uint32_t ms = now.tv_sec*1000 + now.tv_nsec/1000000;
    if (x==2000) wl_proxy_marshal(seat_pointer,2,ms,272,y);
    else wl_proxy_marshal(seat_pointer,1,ms,x,y,1920,960);
    wl_proxy_marshal(seat_pointer,4);
    if (wl_display_roundtrip(d)<0) break;
  }
  fclose(in);
  wl_display_disconnect(d);
}
