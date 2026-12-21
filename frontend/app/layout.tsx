import type { Metadata } from 'next';
import { Providers } from '@/components/providers';
import { isCilogonEnabled } from '@/lib/auth/config';

import './globals.css';
import { ReactScan } from '@/components/react-scan';

export const metadata: Metadata = {
  // Absolute metadata URLs resolve against this deployment's public URL.
  ...(process.env.BETTER_AUTH_URL && {
    metadataBase: new URL(process.env.BETTER_AUTH_URL),
  }),
  // Each route sets its own title; the template keeps the brand last.
  title: { default: 'LLM Hub', template: '%s | LLM Hub' },
  description:
    'Access and deploy state-of-the-art language models for your research and applications.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

const LIGHT_THEME_COLOR = 'hsl(0 0% 100%)';
const DARK_THEME_COLOR = 'hsl(240deg 10% 3.92%)';
const THEME_COLOR_SCRIPT = `\
(function() {
  var html = document.documentElement;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  function updateThemeColor() {
    var isDark = html.classList.contains('dark');
    meta.setAttribute('content', isDark ? '${DARK_THEME_COLOR}' : '${LIGHT_THEME_COLOR}');
  }
  var observer = new MutationObserver(updateThemeColor);
  observer.observe(html, { attributes: true, attributeFilter: ['class'] });
  updateThemeColor();
})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cilogonEnabled = isCilogonEnabled();

  return (
    <html
      lang="en"
      // `next-themes` injects an extra classname to the body element to avoid
      // visual flicker before hydration. Hence the `suppressHydrationWarning`
      // prop is necessary to avoid the React hydration mismatch warning.
      // https://github.com/pacocoursey/next-themes?tab=readme-ov-file#with-app
      suppressHydrationWarning
    >
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.brand.illinois.edu/illinois.css"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: THEME_COLOR_SCRIPT,
          }}
        />
      </head>
      <ReactScan />
      <body className="antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded focus:bg-background focus:px-3 focus:py-2 focus:text-foreground focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        <Providers isCilogonEnabled={cilogonEnabled}>{children}</Providers>
      </body>
    </html>
  );
}
