g# Babarakesh's Brain

Private life journal. Phase 1: foundation + Tasks (tags, sub-tasks, Covey quadrants, status, repeats, Today view).
React + Vite, Supabase (database + Google login), deployed to GitHub Pages. Installable as a PWA.

## 1. Supabase
1. Create a free project at supabase.com.
2. SQL Editor: paste and run `supabase/schema.sql`.
3. Project Settings > API: copy the **Project URL** and **anon public key**.

## 2. Google sign-in
1. Google Cloud Console: create a project, then APIs & Services > OAuth consent screen (External, add yourself as a test user).
2. Credentials > Create OAuth client ID > Web application. Add this authorised redirect URI:
   `https://YOUR-PROJECT.supabase.co/auth/v1/callback`
3. Supabase: Authentication > Providers > Google: enable, paste the client ID and secret.
4. Supabase: Authentication > URL Configuration: set Site URL to your GitHub Pages address
   (`https://YOURNAME.github.io/REPO/`) and add `http://localhost:5173` to Redirect URLs.
5. After you have signed in once, turn off "Allow new users to sign up" (Authentication > Sign In / Providers) so nobody else can create an account.

## 3. Run locally in VS Code
```
cp .env.example .env     # then fill in both values
npm install
npm run dev
```

## 4. Deploy
1. Push to a GitHub repo on the `main` branch.
2. Repo Settings > Secrets and variables > Actions: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Repo Settings > Pages > Source: **GitHub Actions**. Every push to `main` redeploys.

The anon key is safe in a public site: row-level security means each account only reaches its own rows.
Never put journal data in the repo.

## Adding the next section
Create `src/features/<name>/`, add its tables to a new SQL file with the same row-level security pattern,
then set `ready: true` and `view` for it in `SECTIONS` in `src/App.jsx`.
