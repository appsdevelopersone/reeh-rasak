import type { Config } from "tailwindcss";

// نظام الألوان مشتق من هوية «ريّح راسك»: جادي/تيل للعلامة، أخضر لـ«له»،
// برتقالي دافئ لـ«عليه» (بدرجات متعددة كما يطلب FR-13 / C6).
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#1F6F5C",
          dark: "#0F4A3D",
          light: "#4FA88F",
        },
        gold: "#C9971F",
        credit: {
          light: "#DCF5E3",
          DEFAULT: "#2F9E44",
          strong: "#1F7A33",
        },
        debit: {
          light: "#FCE4D6",
          DEFAULT: "#E8622C",
          strong: "#C24A1B",
        },
      },
      fontFamily: {
        display: ["Almarai", "sans-serif"],
        body: ["IBM Plex Sans Arabic", "Tajawal", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
