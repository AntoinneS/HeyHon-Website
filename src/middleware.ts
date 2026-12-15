import { defineMiddleware } from 'astro:middleware';

const LEGACY_REDIRECTS: Record<string, string> = {
  '/index.html': '/',
  '/shop.html': '/shop',
  '/story.html': '/story',
  '/why-hey-hon.html': '/why-hey-hon',
  '/delivery.html': '/delivery',
  '/recipes.html': '/recipes',
  '/ship-honey-to-usa.html': '/international',
  '/ship-honey-to-usa': '/international',
};

export const onRequest = defineMiddleware(async ({ request, url }, next) => {
  const hostname = url.hostname.toLowerCase();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const protocol = forwardedProto || url.protocol.replace(':', '').toLowerCase();

  const isApexHost = hostname === 'heyhonjamaica.com';
  const isWwwHost = hostname === 'www.heyhonjamaica.com';
  const needsHostOrProtoRedirect = isWwwHost || (isApexHost && protocol === 'http');

  const redirectTargetPath = LEGACY_REDIRECTS[url.pathname];

  if (needsHostOrProtoRedirect || redirectTargetPath) {
    const targetPath = redirectTargetPath ?? url.pathname;
    const origin = isWwwHost || isApexHost ? 'https://heyhonjamaica.com' : url.origin;
    const destination = `${origin}${targetPath}${url.search}`;

    return new Response(null, {
      status: 301,
      headers: {
        Location: destination,
      },
    });
  }

  return next();
});
