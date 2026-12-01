// Temporary diagnostic endpoint — removed once the contact form is verified.
export async function onRequestGet() {
  const out = {};
  try {
    const res = await fetch('https://example.com/');
    out.example = { ok: res.ok, status: res.status };
  } catch (error) {
    out.example = { error: String((error && error.message) || error) };
  }
  try {
    const res = await fetch('https://api.resend.com/domains', {
      headers: { authorization: 'Bearer probe' },
    });
    out.resend = { ok: res.ok, status: res.status };
  } catch (error) {
    out.resend = { error: String((error && error.message) || error) };
  }
  return new Response(JSON.stringify(out), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
