import next from "eslint-config-next/core-web-vitals";
export default [...next, { rules: { "react-hooks/exhaustive-deps": "off", "react-hooks/set-state-in-effect": "off", "react-hooks/purity": "off", "react-hooks/refs": "off", "react-hooks/immutability": "off", "@next/next/no-img-element": "off" } }, { ignores: [".next/**", "*.mjs", "!eslint.config.mjs"] }];
