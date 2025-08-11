
# DigitalOcean App Platform Quickstart (Prefilled)

Replace placeholders in the commands below with your real `DATABASE_URL` and `LEADERBOARD_SECRET` if running locally with doctl.

```bash
doctl auth init
# Validate the spec
doctl apps spec validate .do/app.yaml

# Create the app (first time)
doctl apps create --spec .do/app.yaml

# Later, update the app after pushes
doctl apps update $(doctl apps list --format ID --no-header) --spec .do/app.yaml
```

GitHub Actions is already set to trigger updates when pushing to `main` if you add repo secrets:
- `DIGITALOCEAN_ACCESS_TOKEN`
- `DIGITALOCEAN_APP_ID` (App → Settings → Copy ID)
