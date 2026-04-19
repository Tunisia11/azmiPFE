# Alumora Doors

Modern aluminium doors and windows storefront with a Node.js backend, SQLite storage, supplier management, quote requests, and real admin authentication.

## Run Locally

```bash
npm start
```

Open:

```text
http://localhost:3000
```

## Admin

Click **Admin access** and create the first admin account. The app stores the password with `crypto.scrypt` hashing and uses an HTTP-only session cookie.

## Data

The SQLite database is created locally at:

```text
data/alumora.sqlite
```

Database files are ignored by git so private admin, supplier, product, quote, and message data is not uploaded to GitHub.
