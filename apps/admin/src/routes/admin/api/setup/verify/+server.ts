import { json } from '@sveltejs/kit';
import { gateway, GatewayError, OTP_COOKIE_NAME, openOtp } from '$lib/server/adminAuth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
  if (!locals.authenticated || !locals.sessionId) {
    return json({ success: false, message: 'Admin login required' }, { status: 401 });
  }

  const pending = openOtp(locals.sessionId, cookies.get(OTP_COOKIE_NAME));
  if (!pending) {
    return json({ success: false, message: 'Request a new OTP first' }, { status: 400 });
  }

  try {
    const body = await request.json();
    await gateway('/internal/admin/session/verify', {
      method: 'POST',
      body: JSON.stringify({
        phone: pending.phone,
        otp_token: pending.token,
        device_id: pending.deviceId,
        otp: body?.otp
      })
    });
    cookies.delete(OTP_COOKIE_NAME, { path: '/admin' });
    return json({ success: true });
  } catch (error: any) {
    const status = error instanceof GatewayError ? error.status : 502;
    return json({
      success: false,
      code: error.code || 'OTP_VERIFICATION_FAILED',
      message: error.message || 'OTP verification failed'
    }, { status });
  }
};
