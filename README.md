# Homeroom

Student dashboard (static page in `public/`) plus one serverless function, `api/deadlines.js`,
that reads your private ManageBac calendar on the server and returns upcoming deadlines.

Environment variables (set in Vercel, never in code):
- `MANAGEBAC_ICAL_URL` your ManageBac calendar link (Subscribe to Calendar)
- `ACCESS_KEY` a password the site must send to read `/api/deadlines`

Enter the same access key once on the ManageBac page inside the app, then press Sync.
Data is stored in the browser (localStorage). The AI study assistant only works when Homeroom is opened inside Claude.
