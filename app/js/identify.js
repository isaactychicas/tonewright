// Works out which song you mean from a name, a link or an audio file. Nothing is downloaded from streaming services.
const ITUNES = 'https://itunes.apple.com/';
const toSong = r => ({ song: r.trackName, artist: r.artistName, album: r.collectionName || '', year: (r.releaseDate || '').slice(0, 4), art: (r.artworkUrl100 || '').replace('100x100', '300x300') });

export function cleanTitle(t) {
  return t.replace(/[([](?:[^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|live|hd|4k|remaster(?:ed)?)\b[^)\]]*)[)\]]/gi, ' ').replace(/\s*\|.*$/, '').replace(/\b(official (music )?video|lyric video)\b/gi, '').replace(/\s+/g, ' ').trim();
}

export function parseLink(text) {
  let t = text.trim(), u;
  if (/^([\w-]+\.)*(youtube\.com|youtu\.be|spotify\.com|apple\.com)\//i.test(t)) t = 'https://' + t;
  try { u = new URL(t); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.replace(/^((www|m|music|open|geo)\.)+/, '');
  if (h === 'youtube.com' || h === 'youtu.be') {
    const id = h === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|live|embed)\/([^/]+)/)?.[1];
    return id && /^[\w-]{6,20}$/.test(id) ? { service: 'YouTube', lookup: 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id) } : { service: 'YouTube' };
  }
  if (h === 'spotify.com') {
    const id = u.pathname.match(/\/track\/(\w+)/)?.[1];
    return id ? { service: 'Spotify', lookup: 'https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + id) } : { service: 'Spotify' };
  }
  if (h === 'apple.com' || h === 'itunes.apple.com') {
    const id = u.searchParams.get('i') || u.pathname.match(/\/song\/(?:[^/]+\/)?(\d+)/)?.[1];
    return id ? { service: 'Apple Music', lookup: `${ITUNES}lookup?id=${id}` } : { service: 'Apple Music' };
  }
  return { service: u.hostname, unsupported: true };
}

export async function searchSongs(term, httpJson) {
  const r = await httpJson(`${ITUNES}search?media=music&entity=song&limit=12&term=${encodeURIComponent(term)}`);
  const seen = new Set();
  return (r.results || []).map(toSong).filter(s => { const k = `${s.song}|${s.artist}`.toLowerCase(); return s.song && !seen.has(k) && seen.add(k); }).slice(0, 6);
}

export async function identify(text, httpJson) {
  const link = parseLink(text);
  if (!link) return { matches: await searchSongs(text.trim(), httpJson), query: text.trim() };
  if (link.unsupported) throw new Error('Links from YouTube, Spotify and Apple Music work. For anything else, type the song name.');
  if (!link.lookup) throw new Error(`That ${link.service} link doesn’t point to one song. Open the song and copy its link.`);
  const r = await httpJson(link.lookup);
  if (link.service === 'Apple Music') return { matches: (r.results || []).filter(x => x.trackName).map(toSong), query: text };
  const title = cleanTitle(r.title || '');
  const query = link.service === 'YouTube' && !/ [-–] /.test(title) ? `${title} ${(r.author_name || '').replace(/ - Topic$|VEVO$/i, '')}` : title;
  return { matches: await searchSongs(query, httpJson), query: query.trim(), guess: true };
}

const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Miraculum (Instrumental)" and "Miraculum - Live" are still "Miraculum".
const bare = s => norm((s || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '')) || norm(s);
// A rig for this exact song wins over the artist's general rig.
export function findRig(rigs, { artist, song }) {
  // Split the credit as written; "and" stays, because bands are called that.
  const names = (artist || '').split(/\s*[,&/;()]\s*|\s+(?:feat\.?|ft\.?|featuring|with|x)\s+/i).map(norm).filter(Boolean).concat(norm(artist));
  const own = rigs.filter(r => names.includes(norm(r.artist)));
  return own.find(r => r.song && bare(r.song) === bare(song)) || own.find(r => !r.song) || null;
}
