import { describe, expect, it } from 'vitest';
import { adresse, moteur } from './moteurs';

describe('barre d’adresse', () => {
  it('garde les adresses web', () => {
    expect(adresse('https://exemple.fr/a?b=1')).toBe('https://exemple.fr/a?b=1');
    expect(adresse('  HTTP://Exemple.fr ')).toBe('http://exemple.fr/');
  });
  it('complète les noms de site', () => {
    expect(adresse('wikipedia.org')).toBe('https://wikipedia.org/');
    expect(adresse('fr.wikipedia.org/wiki/Lumière')).toBe('https://fr.wikipedia.org/wiki/Lumi%C3%A8re');
    expect(adresse('localhost:8080/x')).toBe('http://localhost:8080/x');
    expect(adresse('192.168.1.1')).toBe('http://192.168.1.1/');
  });
  it('cherche le reste', () => {
    expect(adresse('météo paris')).toBe('https://www.google.com/search?q=m%C3%A9t%C3%A9o%20paris');
    expect(adresse('chat', 'duckduckgo')).toBe('https://duckduckgo.com/?q=chat');
    expect(adresse('javascript:alert(1)', 'qwant')).toBe('https://www.qwant.com/?q=javascript%3Aalert(1)');
    expect(adresse('file:///etc/passwd')).toMatch(/^https:\/\/www\.google\.com\/search\?q=file/);
    expect(adresse('3.14')).toMatch(/search\?q=3\.14$/);
  });
  it('page d’accueil et moteur inconnu', () => {
    expect(adresse('', 'ecosia')).toBe('https://www.ecosia.org/');
    expect(moteur('inconnu').n).toBe('Google');
  });
});
