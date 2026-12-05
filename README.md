# AFTCM Frontend

The Next.js frontend serves the Onehaatbd team inbox and the public privacy policy.

Run `npm ci` and `npm run dev` for local development. The app listens on port 3002 and defaults to the NestJS backend on port 3001. To use a different backend, copy `.env.example` to `.env.local` and set `INBOX_API_URL`.

For Vercel, import this repository using the Next.js preset and the repository root. Set `INBOX_API_URL` to the backend HTTPS origin. The public privacy policy is available at `/privacy-policy`.
