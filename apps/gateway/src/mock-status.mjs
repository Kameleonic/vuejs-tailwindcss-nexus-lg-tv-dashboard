// Mock status adapter. All values are sample data. "unknown" means no capability
// discovery has been performed; nothing here contacts a NAS, TV, or other service.

export const HEALTH_BODY = Object.freeze({
  status: 'ok',
  service: 'nexus-gateway',
  mode: 'mock',
});

export const STATUS_BODY = Object.freeze({
  mode: 'mock',
  services: Object.freeze([
    Object.freeze({ id: 'nas', name: 'Network storage', state: 'unknown' }),
    Object.freeze({ id: 'home-assistant', name: 'Home Assistant', state: 'unknown' }),
  ]),
});
