import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import importPlugin from 'eslint-plugin-import';
import tailwindcssPlugin from 'eslint-plugin-tailwindcss';
import jsxA11y from 'eslint-plugin-jsx-a11y';

// jsx-a11y's recommended rules, as errors (see #219): a new accessibility
// problem fails lint, and so CI. Suppress a false positive on one line with
// `// eslint-disable-next-line jsx-a11y/<rule> -- <reason>`. Next's config
// already registers the jsx-a11y plugin, so only the rules are added here.
const jsxA11yErrorRules = Object.fromEntries(
  Object.entries(jsxA11y.flatConfigs.recommended.rules).map(([rule, setting]) => {
    const [level, ...options] = Array.isArray(setting) ? setting : [setting];
    const off = level === 'off' || level === 0;
    return [rule, off ? 'off' : ['error', ...options]];
  }),
);

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/out/**',
      '**/public/**',
      '**/lib/db/migrations/**',
    ],
  },
  ...nextCoreWebVitals, // Next.js’s recommended rules
  {
    files: ['**/*.{js,jsx,mjs,ts,tsx}'],
    rules: jsxA11yErrorRules,
  },
  {
    plugins: {
      import: importPlugin,
      tailwindcss: tailwindcssPlugin,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
        },
      },
    },
    rules: {
      ...(importPlugin.configs.recommended?.rules ?? {}),
      ...(importPlugin.configs.typescript?.rules ?? {}),
      ...(tailwindcssPlugin.configs.recommended?.rules ?? {}),
      'tailwindcss/no-custom-classname': 'off',
      'tailwindcss/classnames-order': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/static-components': 'off',
      'import/no-anonymous-default-export': 'off',
    },
  },
];
