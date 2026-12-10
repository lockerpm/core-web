const CracoLessPlugin = require('craco-less');
const webpack = require("webpack");
const fs = require("fs");
const path = require('path');

const keyPath = path.resolve(__dirname, './demo.locker.io-key.pem');
const certPath = path.resolve(__dirname, './demo.locker.io.pem');

let httpsConfig = {};

if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
  httpsConfig = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
}

module.exports = {
  babel: {
    plugins: [
      ['import', { libraryName: '@lockerpm/design', libraryDirectory: 'es', style: true }],
    ],
  },
  plugins: [
    {
      plugin: CracoLessPlugin,
      options: {
        lessLoaderOptions: {
          lessOptions: {
            modifyVars: {
              '@primary-color': '#42a5f5',
              '@text-selection-bg': '#1890ff',
            },
            javascriptEnabled: true
          },
        },
      },
    },
  ],
  typescript: {
    enableTypeChecking: false,
  },
  webpack: {
    configure: (config) => {
      // Skip parsing papaparse.min.js to avoid Babel stack overflow
      config.module.noParse = /node_modules\/papaparse\/papaparse\.min\.js/;

      // Exclude papaparse from babel-loader to prevent stack overflow on large minified file
      config.module.rules.forEach((rule) => {
        if (rule.oneOf) {
          rule.oneOf.forEach((oneOfRule) => {
            if (
              oneOfRule.loader &&
              oneOfRule.loader.includes('babel-loader')
            ) {
              if (!oneOfRule.exclude) {
                oneOfRule.exclude = [];
              }
              if (!Array.isArray(oneOfRule.exclude)) {
                oneOfRule.exclude = [oneOfRule.exclude];
              }
              oneOfRule.exclude.push(/node_modules\/papaparse/);
            }

            if (Array.isArray(oneOfRule.use)) {
              oneOfRule.use.forEach((useEntry) => {
                const loader = typeof useEntry === 'string' ? useEntry : useEntry.loader;
                if (loader && loader.includes('sass-loader')) {
                  useEntry.options = {
                    ...useEntry.options,
                    sassOptions: {
                      ...(useEntry.options?.sassOptions || {}),
                      silenceDeprecations: ['legacy-js-api', 'import'],
                    },
                  };
                }
              });
            }
          });
        }
      });

      // ESM-only packages ("type": "module", e.g. @noble/*) make webpack require full paths
      // with extensions, which breaks the extensionless `process/browser` injected below.
      config.module.rules.push({
        test: /\.m?js$/,
        resolve: { fullySpecified: false },
      });

      config.resolve.fallback = {
        ...config.resolve.fallback,
        // Package names, not require.resolve(): CRA's ModuleScopePlugin rejects absolute
        // paths outside src/, but allows requests it resolves from node_modules itself.
        'process/browser': 'process/browser.js',
        process: 'process/browser.js',
        crypto: 'crypto-browserify',
        stream: 'stream-browserify',
        buffer: 'buffer',
        vm: false,
      };
      config.plugins.push(
        new webpack.ProvidePlugin({
          Buffer: ["buffer", "Buffer"],
          process: "process/browser",
        })
      );
      return config;
    },
  },
  devServer: {
    https: httpsConfig
  }
}
