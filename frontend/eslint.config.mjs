import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  {
    files: ["src/**/*.{js,jsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: {
      parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
      globals: { window: "readonly", document: "readonly", navigator: "readonly", console: "readonly", process: "readonly", localStorage: "readonly", sessionStorage: "readonly", fetch: "readonly", setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly", URL: "readonly", URLSearchParams: "readonly", FormData: "readonly", Blob: "readonly", File: "readonly", FileReader: "readonly", alert: "readonly", confirm: "readonly", google: "readonly", AbortController: "readonly", atob: "readonly", btoa: "readonly", Image: "readonly", history: "readonly", location: "readonly", requestAnimationFrame: "readonly", IntersectionObserver: "readonly", ResizeObserver: "readonly", crypto: "readonly", XMLSerializer: "readonly" },
    },
    rules: {
      "no-undef": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
];
