import 'dotenv/config'; // Load environment variables from .env
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { chromium } from 'playwright';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';

const fastify = Fastify({ logger: true });
fastify.register(cors, { origin: true });

const KASCHUSO_CLIENT_ID = 'ppyybShnMerHdtBQ';

const activeSessions = new Map();
let browser;

const SESSION_TIMEOUT_MS = 5 * 60 * 1000;

async function cleanupSession(sessionId) {
    const session = activeSessions.get(sessionId);
    if (session) {
        try {
            // Closing the context kills the specific page/process for this user
            await session.context.close();
            console.log(`[Cleanup] Successfully closed context for session: ${sessionId}`);
        } catch (err) {
            console.error(`[Cleanup Error] Failed to close context for ${sessionId}:`, err.message);
        } finally {
            activeSessions.delete(sessionId);
        }
    }
}

fastify.addHook('onReady', async () => {
    browser = await chromium.launch({
        headless: process.env.HEADLESS === 'true', // Must be true for VPS
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',             // Required for many Linux environments
            '--disable-dev-shm-usage'  // Prevents crashes on low-RAM VPS
        ]
    })
});

const generateAuthBundle = () => {
    const b64 = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const verifier = b64(crypto.randomBytes(32));
    const challenge = b64(crypto.createHash('sha256').update(verifier).digest());
    const state = b64(crypto.randomBytes(16));
    const nonce = b64(crypto.randomBytes(16));
    return { verifier, challenge, state, nonce };
};

// Helper to poll for the code in the URL
async function waitForCodeInUrl(page, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const url = page.url();
        if (url.includes('code=')) {
            const urlObj = new URL(url);
            return urlObj.searchParams.get('code');
        }
        await new Promise(r => setTimeout(r, 500)); // Poll every 500ms
    }
    throw new Error("Timeout: Code not found in URL after submission.");
}

fastify.post('/auth/login', async (request, reply) => {
    const { username, password, school } = request.body;
    const bundle = generateAuthBundle();

    const context = await browser.newContext();
    const page = await context.newPage();

    const authUrl = `https://kaschuso.so.ch/public/${school.toLowerCase()}/authorize.php` +
        `?response_type=code&client_id=${KASCHUSO_CLIENT_ID}` +
        `&state=${bundle.state}&redirect_uri=&scope=openid%20offline_access` +
        `&code_challenge=${bundle.challenge}&code_challenge_method=S256&nonce=${bundle.nonce}`;

    try {
        await page.goto(authUrl, { waitUntil: 'domcontentloaded' });
        await page.locator('#login').fill(username);
        await page.locator('#passwort').fill(password);
        await page.click('.login-submit');

        // Give it a moment to react
        await new Promise(r => setTimeout(r, 2000));

        if (page.url().includes('code=')) {
            const code = new URL(page.url()).searchParams.get('code');
            const data = await exchangeTokens(page, bundle, school, code);
            await context.close();
            return { status: 'SUCCESS', ...data };
        }

        if (await page.isVisible('#pin')) {
            const sessionId = uuidv4();
            activeSessions.set(sessionId, { context, page, bundle, school });
            setTimeout(() => cleanupSession(sessionId), SESSION_TIMEOUT_MS);
            return { status: 'OTP_REQUIRED', sessionId };
        }

        throw new Error("Login failed or incorrect credentials");
    } catch (err) {
        await context.close();
        reply.status(401).send({ status: 'ERROR', message: err.message });
    }
});

fastify.post('/auth/otp', async (request, reply) => {
    const { sessionId, otp } = request.body;
    const session = activeSessions.get(sessionId);
    if (!session) return reply.status(410).send({ error: 'Session expired' });

    const { page, context, bundle, school } = session;

    try {
        await page.locator('#pin').fill(otp);
        await page.click('.login-submit');

        const code = await waitForCodeInUrl(page);
        const data = await exchangeTokens(page, bundle, school, code);

        // IMPORTANT: Cleanup after success
        await cleanupSession(sessionId);
        return { status: 'SUCCESS', ...data };

    } catch (err) {
        console.error("OTP Error:", err.message);

        // Optional: If it's a timeout error, the session is likely dead anyway.
        if (err.message.includes('Timeout')) {
            await cleanupSession(sessionId);
            return reply.status(408).send({ status: 'ERROR', message: "Session timed out" });
        }

        reply.status(400).send({ status: 'ERROR', message: err.message });
    }
});

async function exchangeTokens(page, bundle, school, code) {
    const tokenUrl = `https://kaschuso.so.ch/public/${school.toLowerCase()}/token.php`;
    const response = await page.request.post(tokenUrl, {
        form: {
            grant_type: 'authorization_code',
            code,
            redirect_uri: '',
            code_verifier: bundle.verifier,
            client_id: KASCHUSO_CLIENT_ID
        }
    });

    const data = await response.json();
    await page.context().close();
    return data;
}

fastify.addHook('onClose', async (instance) => {
    if (browser) {
        await browser.close();
        console.log('Browser closed on server shutdown');
    }
});

fastify.listen({ port: parseInt(process.env.PORT) || 3000, host: '0.0.0.0' });