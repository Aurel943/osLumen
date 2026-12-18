import { describe, expect, it } from 'vitest';
import { adresse, afficherUrl, completer, frequents, jour, lisible, moteur, site } from './moteurs';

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


describe('aides du Navigateur', () => {
  it('adresse lisible et site', () => {
    expect(lisible('https://www.exemple.fr/')).toBe('exemple.fr');
    expect(lisible('http://exemple.fr/a/b')).toBe('exemple.fr/a/b');
    expect(site('https://www.wikipedia.org/wiki/X')).toBe('wikipedia.org');
    expect(site('about:blank')).toBe('');
  });
  it('complète l’adresse tapée', () => {
    const h = ['https://www.wikipedia.org/wiki/Paris', 'https://github.com/'];
    expect(completer('wik', h)).toBe('wikipedia.org');
    expect(completer('wikipedia.org/w', h)).toBe('wikipedia.org/wiki/Paris');
    expect(completer('git', h)).toBe('github.com');
    expect(completer('w', h)).toBeNull();
    expect(completer('wiki pedia', h)).toBeNull();
    expect(completer('github.com', h)).toBeNull();
  });
  it('sites fréquents', () => {
    const h = ['https://a.fr/1', 'https://a.fr/2', 'https://www.b.fr/x', 'about:blank', 'https://c.fr/'].map(url => ({ url, titre: '' }));
    expect(frequents(h, 5)).toEqual([{ url: 'https://a.fr/', titre: 'a.fr' }, { url: 'https://www.b.fr/', titre: 'b.fr' }, { url: 'https://c.fr/', titre: 'c.fr' }]);
    expect(frequents(h, 1, ['https://a.fr/'])[0].titre).toBe('b.fr');
  });
  it('jour d’une visite', () => {
    const m = new Date(2026, 11, 18, 10).getTime();
    expect(jour(new Date(2026, 11, 18, 1).getTime(), m)).toBe('Aujourd’hui');
    expect(jour(new Date(2026, 11, 17, 23).getTime(), m)).toBe('Hier');
    expect(jour(new Date(2026, 11, 10).getTime(), m)).toMatch(/10 décembre/);
  });

  it('adresses avec accents lisibles', () => {
    expect(afficherUrl('https://fr.wikipedia.org/wiki/%C3%89t%C3%A9_(saison)')).toBe('https://fr.wikipedia.org/wiki/Été_(saison)');
    expect(afficherUrl('https://xn--caf-dma.fr/a%20b%2Fc')).toBe('https://café.fr/a%20b%2Fc');
    expect(afficherUrl('https://xn--mnchen-3ya.de/')).toBe('https://münchen.de/');
    expect(afficherUrl('https://xn--pple-43d.com/')).toBe('https://xn--pple-43d.com/');
    expect(afficherUrl('https://x.fr/?q=%E2%82%AC%26')).toBe('https://x.fr/?q=€%26');
    expect(afficherUrl('https://x.fr/%ZZ%C3')).toBe('https://x.fr/%ZZ%C3');
    expect(lisible('https://www.xn--caf-dma.fr/cr%C3%A8me')).toBe('café.fr/crème');
  });
});
