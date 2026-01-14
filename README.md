# Notely Auth Bridge

A lightweight authentication bridge for [Notely](https://github.com/thilojaeggi/notely) (or other apps) that interfaces with the Kaschuso OAuth flow. It uses [Playwright](https://playwright.dev/) to handle the login interaction, specifically dealing with potential OTP requirements and headless browser automation.

This obviously isn't a pretty way to do it and i'd rather it work without a browser but it works for now.

## Features

- **OAuth 2.0 Flow Automation**: Handles the interaction with the Kaschuso login page.
- **OTP Handling**: Detects when an OTP (Authenticar App) is required and pauses the flow, providing a session ID to the client to submit the code.
- **Headless Support**: Runs completely headless, suitable for VPS deployment.
- **Session Management**: Cleans up browser contexts and pages automatically after timeout or success.

## Prerequisites

- [Node.js](https://nodejs.org/) (v16 or higher)
- Dependencies required for Playwright (if running on Linux/VPS)

## Installation

1.  Clone the repository:
    ```bash
    git clone https://github.com/thilojaeggi/notely-auth-proxy.git
    cd notely-auth-proxy
    ```

2.  Install dependencies:
    ```bash
    npm install
    ```

3.  Install Playwright browsers:
    ```bash
    npx playwright install chromium
    ```

## Configuration

1.  Copy the example environment file:
    ```bash
    cp .env.example .env
    ```

2.  Edit `.env` (optional):
    - `PORT`: The port the server should listen on (default: `3000`).
    - `HEADLESS`: Set to `true` for production/VPS, `false` for debugging (default: `true`).

## Usage

Start the server:

```bash
npm start
```

For development with auto-restart:

```bash
npm run dev
```

## API Endpoints

### `POST /auth/login`

Initiates the login flow.

**Body:**
```json
{
  "username": "your_username",
  "password": "your_password",
  "school": "your_school_id"
}
```

**Response (Success):**
```json
{
  "status": "SUCCESS",
  "access_token": "...",
  "expires_in": 3600,
  "token_type": "Bearer",
  "scope": "...", // Probably null
  "refresh_token": "...",
}
```

**Response (OTP Required):**
```json
{
  "status": "OTP_REQUIRED",
  "sessionId": "uuid-session-id"
}
```

### `POST /auth/otp`

Submits the OTP code for a pending session.

**Body:**
```json
{
  "sessionId": "uuid-session-id",
  "otp": "123456"
}
```

**Response:** Same as `/auth/login` success.

## Deployment on Linux/VPS

If deploying to a Linux environment (e.g., Ubuntu VPS), you may need to install system dependencies for Playwright:

```bash
npx playwright install-deps
```

Ensure your `.env` has `HEADLESS=true`.

## License

GNU AGPL v3