import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateTOTPSecret, generateBackupCodes } from '@/lib/security';
import { encryptCredential } from '@/lib/crypto';
import { requireAuthOr401 } from '@/lib/authServer';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;
    const user = auth.user;

    // Generate TOTP Secret & 8 Backup Codes
    const { secret, otpauthUrl } = generateTOTPSecret(user.email, 'HELP U');
    const { plainCodes, hashedCodes } = generateBackupCodes(8);

    // Encrypt secret with AES-256 for safe transit/storage
    const encryptedSecret = encryptCredential(secret);

    // Save pending setup state to user record
    await db.updateUser(user.id, {
      twoFactorSecret: encryptedSecret,
      backupCodes: hashedCodes,
    });

    return NextResponse.json({
      success: true,
      secret, // Base32 secret for manual entry
      otpauthUrl, // Can be rendered as QR code
      backupCodes: plainCodes, // Plain backup codes shown ONCE to user
    });
  } catch (err: any) {
    console.error('2FA setup error:', err);
    return NextResponse.json({ error: 'Failed to initiate 2FA setup' }, { status: 500 });
  }
}
