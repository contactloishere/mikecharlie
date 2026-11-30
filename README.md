# Mike Charlie Co.

Website, member dashboard, partner portal and admin dashboard for Mike Charlie Co. (El Nido, Palawan). Live at https://www.mikecharlieco.com.

Plain HTML and JavaScript on Vercel, with Supabase for the database, login and file storage.

| Part | Address |
|---|---|
| Shop | `/` |
| Member dashboard | `/account`, `/checkout` |
| Partner portal (hotels and retail stores) | `/partner-portal` |
| Partner program page | `/partner-program` |
| Admin dashboard | `/admin` |

**Read the full build guide: [docs/BUILD-GUIDE.md](docs/BUILD-GUIDE.md)** for the architecture, database, business rules, step-by-step build history, setup checklist and gotchas.

Other notes: `partner-portal/BUILD-PLAN.md` (original stage plan), `sql/` (database setup in run order).

Secrets (Supabase service key, Telegram token) live only in Vercel environment variables, never in this repo.
