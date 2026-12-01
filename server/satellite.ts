import type { GeocodedPlace, SatelliteScene } from '../src/types.ts';

const ALLOWED_STAC_HOST = 'earth-search.aws.element84.com';
const ALLOWED_NOMINATIM_HOST = 'nominatim.openstreetmap.org';
const ALLOWED_PREVIEW_HOSTS = new Set([
  'sentinel-cogs.s3.us-west-2.amazonaws.com',
  'earth-search.aws.element84.com',
  'landsatlook.usgs.gov',
]);

export function getIsroBhuvanStatus(): {
  connected: boolean;
  message: string;
} {
  const token = process.env.BHUVAN_API_TOKEN?.trim();
  if (token && token.length > 8) {
    return {
      connected: true,
      message: 'ISRO / NRSC Bhuvan institutional token configured.',
    };
  }
  return {
    connected: false,
    message:
      'ISRO / NRSC Bhuvan requires an authorized institutional token. Using accessible Sentinel-1 SAR, Sentinel-2 Optical, Landsat, NASA GIBS, and Esri World Imagery.',
  };
}

export async function searchGeocodePlaces(query: string): Promise<GeocodedPlace[]> {
  const clean = query.trim();
  if (!clean) return [];

  const url = new URL(`https://${ALLOWED_NOMINATIM_HOST}/search`);
  url.searchParams.set('q', clean);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '6');
  url.searchParams.set('addressdetails', '1');

  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': 'DisasterIQ-AI/1.0 (Emergency Operations Mapping)',
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Location search failed (${res.status}).`);
  }

  const rows = (await res.json()) as Array<{
    display_name: string;
    lat: string;
    lon: string;
    boundingbox: [string, string, string, string];
    type?: string;
  }>;

  return rows.map((r) => ({
    displayName: r.display_name,
    lat: Number(r.lat),
    lon: Number(r.lon),
    boundingbox: [
      Number(r.boundingbox[0]),
      Number(r.boundingbox[1]),
      Number(r.boundingbox[2]),
      Number(r.boundingbox[3]),
    ],
    type: r.type || 'location',
  }));
}

export async function reverseGeocodePoint(lat: number, lon: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return 'Unknown Location';
  }
  try {
    const url = new URL(`https://${ALLOWED_NOMINATIM_HOST}/reverse`);
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lon));
    url.searchParams.set('format', 'json');
    url.searchParams.set('zoom', '14');

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'DisasterIQ-AI/1.0 (Emergency Operations Mapping)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    const data = (await res.json()) as { display_name?: string };
    return data.display_name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  } catch {
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
}

export async function searchSatelliteScenes(params: {
  bbox: [number, number, number, number]; // [west, south, east, north]
  collection: 'sentinel-2-l2a' | 'sentinel-1-grd' | 'landsat-c2-l2';
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}): Promise<SatelliteScene[]> {
  const [west, south, east, north] = params.bbox;
  if (
    ![west, south, east, north].every(Number.isFinite) ||
    west < -180 ||
    east > 180 ||
    south < -90 ||
    north > 90
  ) {
    throw new Error('Invalid bounding box coordinates.');
  }

  const endpoint = `https://${ALLOWED_STAC_HOST}/v1/search`;
  const body: Record<string, unknown> = {
    collections: [params.collection],
    bbox: [west, south, east, north],
    limit: Math.min(10, Math.max(1, params.limit || 6)),
  };

  if (params.dateFrom || params.dateTo) {
    const start = params.dateFrom ? `${params.dateFrom}T00:00:00Z` : '..';
    const end = params.dateTo ? `${params.dateTo}T23:59:59Z` : '..';
    body.datetime = `${start}/${end}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Satellite catalog search failed (${res.status}).`);
  }

  const data = (await res.json()) as {
    features?: Array<{
      id: string;
      collection: string;
      bbox: [number, number, number, number];
      geometry: { type: string; coordinates: unknown };
      properties?: {
        datetime?: string;
        'eo:cloud_cover'?: number;
      };
      assets?: {
        thumbnail?: { href?: string };
        overview?: { href?: string };
        visual?: { href?: string };
      };
    }>;
  };

  const labelMap: Record<string, string> = {
    'sentinel-2-l2a': 'Sentinel-2 L2A Optical',
    'sentinel-1-grd': 'Sentinel-1 SAR (All-Weather Radar)',
    'landsat-c2-l2': 'Landsat Collection-2 Level-2',
  };

  return (data.features || []).map((f) => ({
    id: f.id,
    collection: f.collection,
    sourceLabel: labelMap[f.collection] || f.collection,
    datetime: f.properties?.datetime || '',
    cloudCover:
      typeof f.properties?.['eo:cloud_cover'] === 'number'
        ? Math.round(f.properties['eo:cloud_cover'] * 10) / 10
        : null,
    bbox: f.bbox,
    geometry: f.geometry,
    previewUrl: f.assets?.thumbnail?.href || f.assets?.overview?.href || null,
  }));
}

export async function fetchAllowlistedPreviewImage(rawUrl: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_PREVIEW_HOSTS.has(parsed.hostname)) {
      return null;
    }
    const res = await fetch(parsed.toString());
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength > 8 * 1024 * 1024) return null;
    return {
      buffer: Buffer.from(arr),
      mimeType: contentType.split(';')[0],
    };
  } catch {
    return null;
  }
}
