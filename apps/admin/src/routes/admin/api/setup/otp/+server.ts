import { json } from '@sveltejs/kit';
import { gateway, GatewayError, OTP_COOKIE_NAME, sealOtp } from '$lib/server/adminAuth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
  if (!locals.authenticated || !locals.sessionId) {
    return json({ success: false, message: 'Admin login required' }, { status: 401 });
  }
  try {
    const body = await request.json();
    const data = await gateway('/internal/admin/session/otp', {
      method: 'POST',
      body: JSON.stringify({ phone: body?.phone })
    });
    const sealed = sealOtp(locals.sessionId, {
      phone: data.phone,
      token: data.otpToken,
      deviceId: data.deviceId,
      expiresAt: Date.now() + data.expiresIn * 1000
    });
    cookies.set(OTP_COOKIE_NAME, sealed, {
      path: '/admin',
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      maxAge: data.expiresIn
    });
    return json({ success: true, data: { expires_in: data.expiresIn } });
  } catch (error: any) {
    const status = error instanceof GatewayError ? error.status : 502;
    return json({
      success: false,
      code: error.code || 'OTP_REQUEST_FAILED',
      message: error.message || 'OTP request failed'
    }, { status });
  }
};
