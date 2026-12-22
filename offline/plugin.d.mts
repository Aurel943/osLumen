import type { Plugin } from 'vite';
export function precacheList(bundleFiles: string[], pub: string[]): string[];
export function offline(): Plugin;
