// The API is on the SPA's own domain: in development the dev server forwards /api, /socket.io and /uploads to it
// (proxy.conf.json), and in production the web server in front of the SPA does.
export const environment = {
  production: false,
  apiUrl: '/api/v1',
};
