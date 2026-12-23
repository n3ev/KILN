export const THEME_STORAGE_KEY = "kiln-theme";

/** Runs before paint; without it a light-mode customer sees a dark flash on every load. */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="light")document.documentElement.dataset.theme="light"}catch(e){}`;
