// Public static shell. Do not publish real operational data, tokens or private URLs.
const CONFIG = {
  GOOGLE_CLIENT_ID: '', // optional personal OAuth: configure only on an authenticated private deployment
  YOUR_NAME: '',
  EMAIL_COUNT: 10,
  EVENT_DAYS_AHEAD: 7,
  DRIVE_FILES_COUNT: 8,
  PRIVATE_OPS_ENABLED: false,
  OPS_ENDPOINT: '', // private, authenticated same-origin /api/command-central/status only
  QUICK_LINKS: [
    { label: 'GitHub', url: 'https://github.com/', icon: 'G' },
    { label: 'OpenClaw Docs', url: 'https://docs.openclaw.ai', icon: 'O' },
  ],
};
