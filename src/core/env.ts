/** Vrai dans l'appli de bureau Tauri, faux dans un navigateur. */
export const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
