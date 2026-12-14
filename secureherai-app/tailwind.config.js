const palette = require("./constants/palette.json");

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: palette.accent,
        secondary: {
          DEFAULT: "#4F46E5", // Indigo
          50: "#EEF2FF",
          100: "#E0E7FF",
          200: "#C7D2FE",
          300: "#A5B4FC",
          400: "#818CF8",
          500: "#6366F1",
          600: "#4F46E5",
          700: "#4338CA",
          800: "#3730A3",
          900: "#312E81",
        },
        accent: "#10B981", // Emerald 500 for success states
        background: palette.background,
        surface: palette.paper,
        muted: palette.muted,
        foreground: palette.ink,
        border: palette.line,
        error: palette.danger,
        warning: "#F59E0B", // Amber 500 for warnings
        success: "#10B981", // Emerald 500 for success
        info: "#3B82F6", // Blue 500 for info
      },
      fontFamily: {
        sans: ["System", "ui-sans-serif", "sans-serif"],
      },
      spacing: {
        18: "4.5rem",
        88: "22rem",
      },
      borderRadius: {
        "4xl": "2rem",
      },
      boxShadow: {
        brand: "0 4px 14px 0 rgba(67, 37, 122, 0.15)",
        soft: "0 2px 8px 0 rgba(0, 0, 0, 0.08)",
      },
    },
  },
  plugins: [],
};
