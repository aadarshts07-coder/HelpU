import nodemailer from 'nodemailer';
import { ApplicationRecord } from './types';
import { BRAND } from './config/brand';
import { ensureEnvLoaded } from './env';

function getTransporter() {
  ensureEnvLoaded();
  const host =
    process.env.SMTP_HOST?.trim() || process.env.EMAIL_SERVER_HOST?.trim() || 'smtp.gmail.com';
  const user = process.env.SMTP_USER?.trim() || process.env.EMAIL_SERVER_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || process.env.EMAIL_SERVER_PASSWORD?.trim() || '';
  const port = Number(process.env.SMTP_PORT || process.env.EMAIL_SERVER_PORT) || 587;

  if (!user || !pass) {
    return null; // Development simulation
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

function getSender() {
  ensureEnvLoaded();
  const user = process.env.SMTP_USER?.trim() || process.env.EMAIL_SERVER_USER?.trim() || '';
  return (
    process.env.SMTP_FROM?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    (user
      ? `"${BRAND.displayName} Security" <${user}>`
      : `"${BRAND.displayName} Security" <no-reply@${BRAND.name}>`)
  );
}

/**
 * 1. Verification Email Template
 */
export async function sendVerificationEmail({
  to,
  name,
  verificationUrl,
  otpCode,
}: {
  to: string;
  name: string;
  verificationUrl: string;
  otpCode?: string;
}): Promise<{ success: boolean; simulated?: boolean; messageId?: string }> {
  const transporter = getTransporter();

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
        .card { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
        .header { background: #4f46e5; padding: 28px; color: white; text-align: center; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px; }
        .content { padding: 32px 28px; line-height: 1.6; }
        .btn { display: inline-block; background-color: #4f46e5; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700; font-size: 14px; margin: 20px 0; }
        .otp-box { background: #f1f5f9; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 16px; text-align: center; margin: 20px 0; }
        .otp-code { font-family: monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #4f46e5; }
        .note { font-size: 12px; color: #64748b; margin-top: 20px; }
        .footer { background: #f8fafc; padding: 20px 24px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h1>${BRAND.displayName}</h1>
          <p style="margin: 4px 0 0; opacity: 0.85; font-size: 13px;">Verify Your Email Address</p>
        </div>
        <div class="content">
          <p>Hi <strong>${name || 'there'}</strong>,</p>
          <p>Welcome to <strong>${BRAND.displayName}</strong>. To protect your account and activate automated job applications, please verify that this email address belongs to you.</p>
          
          <div style="text-align: center;">
            <a href="${verificationUrl}" class="btn">Verify Email Address</a>
          </div>

          ${otpCode ? `
            <div class="otp-box">
              <div style="font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 6px; text-transform: uppercase;">Or enter this 6-digit confirmation code:</div>
              <div class="otp-code">${otpCode}</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 6px;">Expires in 10 minutes • Single use</div>
            </div>
          ` : ''}

          <p class="note">
            This verification link expires in 24 hours. If you did not create an account on ${BRAND.displayName}, please ignore this email.
          </p>
        </div>
        <div class="footer">
          © ${new Date().getFullYear()} ${BRAND.displayName} Inc. All rights reserved.<br/>
          Secure autonomous career assistance.
        </div>
      </div>
    </body>
    </html>
  `;

  const plainText = `Hi ${name || 'there'},\n\nWelcome to ${BRAND.displayName}!\n\nPlease verify your email address by visiting this link:\n${verificationUrl}\n\n${otpCode ? `Or enter this 6-digit code: ${otpCode}\n\n` : ''}This link expires in 24 hours.\n\nBest regards,\n${BRAND.displayName} Team`;

  if (!transporter) {
    console.log(`\n================================================================`);
    console.log(`[EMAIL SIMULATION] Verification Email sent to: ${to}`);
    console.log(`🔗 Verification Link: ${verificationUrl}`);
    if (otpCode) console.log(`🔢 6-Digit OTP Code:  ${otpCode}`);
    console.log(`================================================================\n`);
    return { success: true, simulated: true };
  }

  try {
    const info = await transporter.sendMail({
      from: getSender(),
      to,
      subject: `Verify your email for ${BRAND.displayName}`,
      text: plainText,
      html,
    });
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error('Failed to send verification email:', err);
    return { success: false };
  }
}

/**
 * 1b. Google Login 6-Digit Email Verification Code Template
 */
export async function sendLoginVerificationCodeEmail({
  to,
  name,
  code,
}: {
  to: string;
  name: string;
  code: string;
}): Promise<{
  success: boolean;
  simulated?: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  const transporter = getTransporter();

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f8fc; margin: 0; padding: 24px; color: #0f172a; }
        .card { max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08); }
        .header { background: linear-gradient(135deg, #4f46e5, #6366f1); padding: 28px 24px; color: #ffffff; text-align: center; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.4px; }
        .content { padding: 32px 28px; line-height: 1.6; }
        .otp-box { background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 14px; padding: 22px 16px; text-align: center; margin: 24px 0; }
        .otp-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #4338ca; margin-bottom: 8px; }
        .otp-code { font-family: 'Courier New', Courier, monospace; font-size: 38px; font-weight: 900; letter-spacing: 10px; color: #312e81; margin: 4px 0; }
        .expiry { font-size: 12px; font-weight: 600; color: #475569; margin-top: 8px; }
        .ignore-note { font-size: 13px; color: #475569; background: #f8fafc; border-radius: 10px; padding: 12px 14px; border: 1px solid #e2e8f0; margin-top: 20px; }
        .footer { background: #f8fafc; padding: 18px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h1>${BRAND.displayName}</h1>
          <p style="margin: 6px 0 0; opacity: 0.9; font-size: 13px;">Sign-In Verification Code</p>
        </div>
        <div class="content">
          <p style="margin-top: 0;">Hi <strong>${name || 'there'}</strong>,</p>
          <p>Use the verification code below to complete your sign-in to <strong>${BRAND.displayName}</strong>:</p>
          <div class="otp-box">
            <div class="otp-label">Your 6-Digit Verification Code</div>
            <div class="otp-code">${code}</div>
            <div class="expiry">Expires in 10 minutes • Single use only</div>
          </div>
          <p class="ignore-note">If you didn't request this, ignore this email.</p>
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} ${BRAND.displayName} (${BRAND.tagline}). All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;

  const plainText = [
    `${BRAND.displayName} — Sign-In Verification Code`,
    '',
    `Hi ${name || 'there'},`,
    '',
    `Your 6-digit verification code is: ${code}`,
    '',
    'This code expires in 10 minutes and can only be used once.',
    '',
    "If you didn't request this, ignore this email.",
  ].join('\n');

  if (!transporter) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`\n================================================================`);
      console.log(`[DEV EMAIL SIMULATION] Login OTP sent to: ${to}`);
      console.log(`🔢 6-Digit Verification Code: ${code} (Expires in 10 minutes)`);
      console.log(`================================================================\n`);
      return { success: true, simulated: true };
    }
    console.error('[Email] SMTP credentials (SMTP_USER / SMTP_PASS) are missing in production.');
    return {
      success: false,
      errorCode: 'smtp_not_configured',
      errorMessage: 'SMTP_USER and SMTP_PASS are not configured on the server.',
    };
  }

  try {
    const info = await transporter.sendMail({
      from: getSender(),
      to,
      subject: `${code} is your ${BRAND.displayName} verification code`,
      text: plainText,
      html,
    });
    return { success: true, messageId: info.messageId };
  } catch (err: any) {
    console.error('Failed to send login verification code email:', err);
    const codeStr = String(err?.code || '');
    if (codeStr === 'EAUTH' || err?.responseCode === 535) {
      return {
        success: false,
        errorCode: 'smtp_auth_failed',
        errorMessage:
          'Gmail SMTP authentication failed. Check SMTP_USER and make sure SMTP_PASS is a 16-character Gmail App Password.',
      };
    }
    return {
      success: false,
      errorCode: 'smtp_send_failed',
      errorMessage: err?.message || 'Unable to deliver verification email via SMTP.',
    };
  }
}

/**
 * 2. Welcome Email Template
 */
export async function sendWelcomeEmail({
  to,
  name,
}: {
  to: string;
  name: string;
}): Promise<{ success: boolean; simulated?: boolean }> {
  const transporter = getTransporter();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden;">
        <div style="background: #4f46e5; padding: 24px; color: white; text-align: center;">
          <h1 style="margin: 0; font-size: 20px;">Welcome to ${BRAND.displayName}!</h1>
        </div>
        <div style="padding: 28px; line-height: 1.6; color: #1e293b;">
          <p>Hi <strong>${name}</strong>,</p>
          <p>Your email has been successfully verified! Your workspace is active and protected with AES-256 session encryption.</p>
          <p>Here is what you can do right away:</p>
          <ul>
            <li><strong>Build or Upload Your Resume:</strong> Add your education, experience, and top tech skills in Resume Builder.</li>
            <li><strong>Set Application Safety:</strong> Configure Review Mode to approve every application before submission.</li>
            <li><strong>Simulate Interviews:</strong> Try our AI Interview Copilot with real-time STAR scoring.</li>
          </ul>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${appUrl}/dashboard" style="background: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 700;">Go to Dashboard</a>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  if (!transporter) {
    console.log(`[EMAIL SIMULATION] Welcome Email sent to: ${to}`);
    return { success: true, simulated: true };
  }

  try {
    await transporter.sendMail({
      from: getSender(),
      to,
      subject: `Welcome to ${BRAND.displayName} — Your Account is Verified!`,
      html,
    });
    return { success: true };
  } catch (err) {
    console.error('Failed to send welcome email:', err);
    return { success: false };
  }
}

/**
 * 3. Password Reset Request Email
 */
export async function sendPasswordResetEmail({
  to,
  name,
  resetUrl,
}: {
  to: string;
  name: string;
  resetUrl: string;
}): Promise<{ success: boolean; simulated?: boolean }> {
  const transporter = getTransporter();

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden;">
        <div style="background: #4f46e5; padding: 24px; color: white; text-align: center;">
          <h1 style="margin: 0; font-size: 20px;">Password Reset Request</h1>
        </div>
        <div style="padding: 28px; line-height: 1.6; color: #1e293b;">
          <p>Hi <strong>${name || 'there'}</strong>,</p>
          <p>We received a request to reset the password for your ${BRAND.displayName} account.</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${resetUrl}" style="background: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 700;">Reset Your Password</a>
          </div>
          <p style="font-size: 12px; color: #64748b;">
            This link expires in <strong>30 minutes</strong> and can only be used once. If you did not request a password reset, you can safely ignore this message.
          </p>
        </div>
      </div>
    </body>
    </html>
  `;

  if (!transporter) {
    console.log(`\n================================================================`);
    console.log(`[EMAIL SIMULATION] Password Reset Email sent to: ${to}`);
    console.log(`🔗 Reset Link: ${resetUrl}`);
    console.log(`================================================================\n`);
    return { success: true, simulated: true };
  }

  try {
    await transporter.sendMail({
      from: getSender(),
      to,
      subject: `Reset your ${BRAND.displayName} password`,
      html,
    });
    return { success: true };
  } catch (err) {
    console.error('Failed to send reset email:', err);
    return { success: false };
  }
}

/**
 * 4. Password Changed Security Alert
 */
export async function sendPasswordChangedAlert({
  to,
  name,
  ipAddress,
}: {
  to: string;
  name: string;
  ipAddress: string;
}): Promise<{ success: boolean; simulated?: boolean }> {
  const transporter = getTransporter();

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden;">
        <div style="background: #ef4444; padding: 20px; color: white; text-align: center;">
          <h1 style="margin: 0; font-size: 18px;">Security Alert: Password Changed</h1>
        </div>
        <div style="padding: 24px; line-height: 1.6; color: #1e293b; font-size: 13px;">
          <p>Hi <strong>${name}</strong>,</p>
          <p>The password for your ${BRAND.displayName} account was changed on <strong>${new Date().toUTCString()}</strong> from IP address <code>${ipAddress}</code>.</p>
          <p>All other active sessions have been invalidated for your protection.</p>
          <p>If you did not make this change, please contact security immediately or reset your password.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  if (!transporter) {
    console.log(`[EMAIL SIMULATION] Password Changed Alert sent to: ${to} (IP: ${ipAddress})`);
    return { success: true, simulated: true };
  }

  try {
    await transporter.sendMail({
      from: getSender(),
      to,
      subject: `Security Alert: Your ${BRAND.displayName} password was changed`,
      html,
    });
    return { success: true };
  } catch (err) {
    console.error('Failed to send password alert email:', err);
    return { success: false };
  }
}

/**
 * 5. Application Status Email (Preserved)
 */
export async function sendApplicationStatusEmail({
  to,
  application,
  reason,
}: {
  to: string;
  application: ApplicationRecord;
  reason?: string;
}): Promise<{ success: boolean; messageId?: string; simulated?: boolean }> {
  const transporter = getTransporter();

  let statusBadge = '#10B981';
  let statusLabel = 'Successfully Applied';
  let bannerMessage = `Your application for ${application.jobTitle} at ${application.company} was submitted via ${application.portal}.`;

  if (application.status === 'Needs manual action') {
    statusBadge = '#F59E0B';
    statusLabel = 'Action Required';
    bannerMessage = `Attention needed for ${application.jobTitle} at ${application.company} (${reason || 'CAPTCHA / Login wall'}). Automation paused safely.`;
  } else if (application.status === 'Failed') {
    statusBadge = '#EF4444';
    statusLabel = 'Application Failed';
    bannerMessage = `Issue submitting application for ${application.jobTitle} at ${application.company}.`;
  } else if (application.status === 'Pending review') {
    statusBadge = '#6366F1';
    statusLabel = 'Pending Your Approval';
    bannerMessage = `Application form filled for ${application.jobTitle} at ${application.company}. Ready for your review.`;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; padding: 24px; color: #1e293b;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; padding: 24px;">
        <h2 style="margin-top: 0; color: #4f46e5;">${BRAND.displayName} — Application Update</h2>
        <span style="display: inline-block; padding: 4px 12px; border-radius: 9999px; color: white; background-color: ${statusBadge}; font-size: 12px; font-weight: bold;">${statusLabel}</span>
        <p style="margin: 16px 0;">${bannerMessage}</p>
        <p style="font-size: 13px; color: #64748b;"><strong>Job:</strong> ${application.jobTitle} @ ${application.company} (${application.portal})</p>
      </div>
    </body>
    </html>
  `;

  if (!transporter) {
    console.log(`[EMAIL SIMULATION] Application status email sent to: ${to} (Status: ${application.status})`);
    return { success: true, simulated: true };
  }

  try {
    const info = await transporter.sendMail({
      from: getSender(),
      to,
      subject: `[${statusLabel}] ${application.jobTitle} at ${application.company}`,
      html,
    });
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error('Failed to send status email:', err);
    return { success: false };
  }
}
