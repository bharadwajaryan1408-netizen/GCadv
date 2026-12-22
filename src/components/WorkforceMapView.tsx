import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Briefcase,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { ActiveWorkspaceRole, DigitalResume, JobPost } from '../types/hiring';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface PlaceLocationLike {
  lat: () => number;
  lng: () => number;
}

interface PlaceResultLike {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: PlaceLocationLike;
  fetchFields: (opts: { fields: string[] }) => Promise<void>;
}

interface AutocompleteSuggestionLike {
  placePrediction?: {
    placeId?: string;
    text: { text: string };
    toPlace: () => PlaceResultLike;
  };
}

interface PolylineLike {
  setOptions: (opts: { strokeColor?: string; strokeWeight?: number }) => void;
  setMap: (map: unknown) => void;
  getMap: () => unknown;
}

interface ComputedRouteLike {
  createPolylines: () => PolylineLike[];
  viewport?: unknown;
  distanceMeters?: number;
  durationMillis?: number;
}

interface ResolvedCityPin {
  cityKey: string;
  label: string;
  placeId: string;
  formattedAddress: string;
  position: LatLngLiteral;
  jobs: JobPost[];
  resumes: DigitalResume[];
}

interface RouteSummaryInfo {
  destinationLabel: string;
  distanceMeters: number;
  durationMillis: number;
}

// Session-scoped in-memory cache (avoids duplicate Places requests across tab switches)
const sessionCityCache: Record<
  string,
  { placeId: string; formattedAddress: string; position: LatLngLiteral }
> = {};

function triggerQuotaBannerIfExhausted(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.toLowerCase().includes('quota')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function useAutocompleteSuggestions(inputString: string) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionLike[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::IN::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib as unknown as {
        AutocompleteSessionToken: new () => unknown;
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: (req: Record<string, unknown>) => Promise<{
            suggestions: AutocompleteSuggestionLike[];
          }>;
        };
      };

      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: ['in'],
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          triggerQuotaBannerIfExhausted(err);
          setError(err instanceof Error ? err.message : 'Unable to fetch place suggestions.');
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setError(null);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, retry, resetSession };
}

interface RouteOverlayProps {
  origin: LatLngLiteral | null;
  destination: LatLngLiteral | null;
  destinationLabel: string;
  travelMode: 'DRIVING' | 'TWO_WHEELER' | 'TRANSIT';
  onSummaryChange: (summary: RouteSummaryInfo | null, errorMsg: string | null, loading: boolean) => void;
}

function RouteOverlay({
  origin,
  destination,
  destinationLabel,
  travelMode,
  onSummaryChange,
}: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<PolylineLike[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<{ routes?: ComputedRouteLike[] }>;
  } | null>(null);
  const onSummaryRef = useRef(onSummaryChange);
  const destinationLabelRef = useRef(destinationLabel);

  useEffect(() => {
    onSummaryRef.current = onSummaryChange;
    destinationLabelRef.current = destinationLabel;
  });

  const originKey = origin ? `${origin.lat},${origin.lng}` : '';
  const destKey = destination ? `${destination.lat},${destination.lng}` : '';

  useEffect(() => {
    if (!originKey || !destKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null, null, false);
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${destKey}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: Promise<{ routes?: ComputedRouteLike[] }>;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const [oLat, oLng] = originKey.split(',').map(Number);
      const [dLat, dLng] = destKey.split(',').map(Number);

      const { Route } = routesLib as unknown as {
        Route: {
          computeRoutes: (req: Record<string, unknown>) => Promise<{
            routes?: ComputedRouteLike[];
          }>;
        };
      };

      activePromise = Route.computeRoutes({
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onSummaryRef.current(null, null, true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          onSummaryRef.current(null, 'No route found between these points.', false);
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#1d4ed8',
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport as Parameters<typeof map.fitBounds>[0]);
        }

        onSummaryRef.current(
          {
            destinationLabel: destinationLabelRef.current,
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
          },
          null,
          false
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        triggerQuotaBannerIfExhausted(err);
        onSummaryRef.current(
          null,
          err instanceof Error ? err.message : 'Unable to calculate commute route.',
          false
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function CityHubMarker({
  pin,
  role,
  isSelected,
  canRoute,
  onSelect,
  onClose,
  onComputeRoute,
}: {
  pin: ResolvedCityPin;
  role: ActiveWorkspaceRole;
  isSelected: boolean;
  canRoute: boolean;
  onSelect: () => void;
  onClose: () => void;
  onComputeRoute: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const hasJobs = pin.jobs.length > 0;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={pin.position}
        title={`${pin.label} (${pin.jobs.length} jobs)`}
        onClick={onSelect}
      >
        <Pin
          background={hasJobs ? '#1d4ed8' : '#059669'}
          borderColor={hasJobs ? '#1e3a8a' : '#065f46'}
          glyphColor="#ffffff"
          glyphText={String(hasJobs ? pin.jobs.length : pin.resumes.length)}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={280} onCloseClick={onClose}>
          <div className="always-light p-1 space-y-2 text-[var(--text)]">
            <div>
              <p className="font-bold text-sm">{pin.label}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{pin.formattedAddress}</p>
            </div>

            <div className="text-xs space-y-1">
              {pin.jobs.length > 0 && (
                <p className="font-semibold text-[var(--blue-text)]">{pin.jobs.length} Open Job(s)</p>
              )}
              {pin.jobs.slice(0, 3).map((j) => (
                <p key={j.id} className="text-[11px] text-[var(--text)] truncate">
                  • {j.title} (₹{j.wageAmount}/{j.wagePeriod === 'hourly' ? 'hr' : 'mo'})
                </p>
              ))}
              {role !== 'candidate' && pin.resumes.length > 0 && (
                <p className="font-semibold text-[var(--green-text)] pt-1">
                  {pin.resumes.length} Verified/Listed Candidate(s)
                </p>
              )}
            </div>

            {canRoute && (
              <button
                type="button"
                onClick={onComputeRoute}
                className="w-full py-1.5 px-2.5 bg-[var(--blue-fill)] hover:brightness-110 text-[var(--on-blue)] text-xs font-semibold rounded-md"
              >
                Calculate Commute Route
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface InnerMapProps {
  role: ActiveWorkspaceRole;
  jobs: JobPost[];
  resumes: DigitalResume[];
}

function WorkforceMapCanvas({ role, jobs, resumes }: InnerMapProps) {
  const apiStatus = useApiLoadingStatus();
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const placesLib = useMapsLibrary('places');

  const [cityPins, setCityPins] = useState<ResolvedCityPin[]>([]);
  const [resolvingCities, setResolvingCities] = useState(false);
  const [cityLookupError, setCityLookupError] = useState<string | null>(null);
  const [selectedCityKey, setSelectedCityKey] = useState<string | null>(null);

  // Places Autocomplete origin search & commute routing
  const [originInput, setOriginInput] = useState('');
  const { suggestions, isLoading: acLoading, error: acError, retry: acRetry, resetSession } =
    useAutocompleteSuggestions(originInput);
  const [originPin, setOriginPin] = useState<{
    label: string;
    address: string;
    position: LatLngLiteral;
  } | null>(null);
  const [routeTarget, setRouteTarget] = useState<{
    label: string;
    position: LatLngLiteral;
  } | null>(null);
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'TWO_WHEELER' | 'TRANSIT'>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummaryInfo | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const resolvedBatchRef = useRef<string | null>(null);

  // Aggregate GoConnect jobs & candidates by unique City, State
  const uniqueCityBuckets = useMemo(() => {
    const buckets: Record<
      string,
      { label: string; jobs: JobPost[]; resumes: DigitalResume[] }
    > = {};

    jobs.forEach((j) => {
      if (!j.city) return;
      const key = `${j.city.trim()}, ${j.state?.trim() || 'India'}`.toLowerCase();
      if (!buckets[key]) {
        buckets[key] = {
          label: `${j.city.trim()}, ${j.state?.trim() || 'India'}`,
          jobs: [],
          resumes: [],
        };
      }
      buckets[key].jobs.push(j);
    });

    resumes.forEach((r) => {
      if (!r.city) return;
      const key = `${r.city.trim()}, ${r.state?.trim() || 'India'}`.toLowerCase();
      if (!buckets[key]) {
        buckets[key] = {
          label: `${r.city.trim()}, ${r.state?.trim() || 'India'}`,
          jobs: [],
          resumes: [],
        };
      }
      buckets[key].resumes.push(r);
    });

    return Object.entries(buckets)
      .sort(
        (a, b) =>
          b[1].jobs.length + b[1].resumes.length - (a[1].jobs.length + a[1].resumes.length)
      )
      .slice(0, 8);
  }, [jobs, resumes]);

  const bucketSignature = uniqueCityBuckets.map(([k]) => k).join('|');

  useEffect(() => {
    if (!placesLib || uniqueCityBuckets.length === 0) return;
    if (resolvedBatchRef.current === bucketSignature) return;
    resolvedBatchRef.current = bucketSignature;

    let cancelled = false;
    setResolvingCities(true);
    setCityLookupError(null);

    const { Place } = placesLib as unknown as {
      Place: {
        searchByText: (req: Record<string, unknown>) => Promise<{
          places?: PlaceResultLike[];
        }>;
      };
    };

    async function resolveCities() {
      const nextPins: ResolvedCityPin[] = [];
      for (const [cityKey, bucket] of uniqueCityBuckets) {
        if (cancelled) return;
        const cached = sessionCityCache[cityKey];
        if (cached) {
          nextPins.push({
            cityKey,
            label: bucket.label,
            placeId: cached.placeId,
            formattedAddress: cached.formattedAddress,
            position: cached.position,
            jobs: bucket.jobs,
            resumes: bucket.resumes,
          });
          continue;
        }

        try {
          const { places } = await Place.searchByText({
            textQuery: `${bucket.label}, India`,
            fields: ['id', 'displayName', 'formattedAddress', 'location'],
            maxResultCount: 1,
          });
          const place = places?.[0];
          if (place?.location) {
            const position = {
              lat: place.location.lat(),
              lng: place.location.lng(),
            };
            const record = {
              placeId: place.id || cityKey,
              formattedAddress: place.formattedAddress || bucket.label,
              position,
            };
            sessionCityCache[cityKey] = record;
            nextPins.push({
              cityKey,
              label: bucket.label,
              ...record,
              jobs: bucket.jobs,
              resumes: bucket.resumes,
            });
          }
        } catch (err) {
          triggerQuotaBannerIfExhausted(err);
          if (!cancelled) {
            setCityLookupError(
              err instanceof Error ? err.message : 'Unable to resolve worksite city locations.'
            );
          }
          break;
        }
      }

      if (!cancelled) {
        setCityPins(nextPins);
        setResolvingCities(false);
        if (map && coreLib && nextPins.length > 0) {
          const { LatLngBounds } = coreLib as unknown as {
            LatLngBounds: new () => { extend: (pt: LatLngLiteral) => void };
          };
          const bounds = new LatLngBounds();
          nextPins.forEach((p) => bounds.extend(p.position));
          map.fitBounds(bounds as Parameters<typeof map.fitBounds>[0], 60);
        }
      }
    }

    void resolveCities();

    return () => {
      cancelled = true;
    };
  }, [placesLib, coreLib, bucketSignature, uniqueCityBuckets, map]);

  const handleSelectAutocomplete = async (suggestion: AutocompleteSuggestionLike) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });
      if (!place.location) return;
      const pos = {
        lat: place.location.lat(),
        lng: place.location.lng(),
      };
      setOriginPin({
        label: place.displayName || suggestion.placePrediction.text.text,
        address: place.formattedAddress || suggestion.placePrediction.text.text,
        position: pos,
      });
      setOriginInput('');
      resetSession();
      if (map) {
        map.panTo(pos);
        map.setZoom(11);
      }
    } catch (err) {
      triggerQuotaBannerIfExhausted(err);
      setCityLookupError(
        err instanceof Error ? err.message : 'Failed to load selected place details.'
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Places Search Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text)]">
              Workforce Hub Map & Commute Explorer
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Explore active GoConnect job hubs and candidate cities across India, search starting
              locations, and calculate commute distances.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--blue-tint)] text-[var(--blue-text)] font-semibold">
              <Briefcase className="w-3.5 h-3.5" />
              {jobs.length} Jobs
            </span>
            {role !== 'candidate' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--green-tint)] text-[var(--green-text)] font-semibold">
                <Users className="w-3.5 h-3.5" />
                {resumes.length} Candidates
              </span>
            )}
          </div>
        </div>

        {/* Origin Search + Travel Mode Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <div className="lg:col-span-7 relative">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                placeholder="Search starting location, industrial area, or railway station..."
                className="w-full pl-9 pr-9 py-2.5 text-sm bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:border-[var(--blue-text)]"
              />
              {acLoading && (
                <Loader2 className="w-4 h-4 text-[var(--blue-text)] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>

            {acError && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--danger)] bg-[var(--danger-tint)] border border-[var(--danger)]/35 rounded-lg px-3 py-1.5">
                <span>{acError}</span>
                <button type="button" onClick={acRetry} className="font-semibold underline">
                  Retry
                </button>
              </div>
            )}

            {suggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-lg divide-y divide-[var(--border)] max-h-60 overflow-y-auto">
                {suggestions.map((s) => {
                  const pred = s.placePrediction;
                  if (!pred) return null;
                  return (
                    <li key={pred.placeId || pred.text.text}>
                      <button
                        type="button"
                        onClick={() => void handleSelectAutocomplete(s)}
                        className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-[var(--blue-tint)] flex items-center gap-2 text-[var(--text)]"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[var(--blue-text)] shrink-0" />
                        <span className="truncate">{pred.text.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
            <select
              value={travelMode}
              onChange={(e) =>
                setTravelMode(e.target.value as 'DRIVING' | 'TWO_WHEELER' | 'TRANSIT')
              }
              className="px-3 py-2.5 text-xs font-semibold border border-[var(--border)] rounded-lg bg-[var(--bg)] text-[var(--text)]"
            >
              <option value="DRIVING">Car / Van Commute</option>
              <option value="TWO_WHEELER">Two-Wheeler</option>
              <option value="TRANSIT">Public Transit</option>
            </select>

            {originPin && (
              <button
                type="button"
                onClick={() => {
                  setOriginPin(null);
                  setRouteTarget(null);
                  setRouteSummary(null);
                }}
                className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-medium text-[var(--text)] bg-[var(--bg)] border border-[var(--border)] hover:bg-[var(--surface-2)] rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
                Clear Origin
              </button>
            )}
          </div>
        </div>

        {originPin && (
          <div className="p-3 bg-[var(--blue-tint)] border border-[var(--blue-text)]/35 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text)]">
            <div className="inline-flex items-center gap-2 min-w-0">
              <Navigation className="w-4 h-4 text-[var(--blue-text)] shrink-0" />
              <span className="truncate">
                <strong>Origin:</strong> {originPin.address} — click any city pin on the map to
                compute commute route & travel time.
              </span>
            </div>
            {routeLoading && (
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--blue-text)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Calculating route...
              </span>
            )}
          </div>
        )}

        {routeSummary && (
          <div className="p-3.5 bg-[var(--green-tint)] border border-[var(--green-text)]/35 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text)]">
            <div className="flex items-center gap-2.5">
              <Navigation className="w-4 h-4 text-[var(--green-text)] shrink-0" />
              <span>
                Route to <strong>{routeSummary.destinationLabel}</strong>:{' '}
                <strong className="font-mono">
                  {(routeSummary.distanceMeters / 1000).toFixed(1)} km
                </strong>
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--green-text)]">
              <Clock className="w-3.5 h-3.5" />
              <span>Approx. {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} mins</span>
            </div>
          </div>
        )}

        {(routeError || cityLookupError) && (
          <div className="p-3 bg-[var(--amber-tint)] border border-[var(--amber)]/40 rounded-lg text-xs text-[var(--text)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[var(--amber)]" />
            <span>{routeError || cityLookupError}</span>
          </div>
        )}
      </div>

      {/* Map Canvas Container (Explicit height required per CF2) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden relative h-[340px] sm:h-[420px] lg:h-[460px]">
          {(apiStatus === APILoadingStatus.FAILED ||
            apiStatus === APILoadingStatus.AUTH_FAILURE) && (
            <div className="absolute inset-0 z-20 bg-[var(--surface-2)] flex flex-col items-center justify-center p-6 text-center gap-2">
              <AlertCircle className="w-8 h-8 text-[var(--danger)]" />
              <p className="text-sm font-semibold text-[var(--text)]">
                Unable to load Google Maps right now
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-md">
                Verify your network connection or Google Maps API quota and try again.
              </p>
            </div>
          )}

          {resolvingCities && (
            <div className="absolute top-3 left-3 z-20 bg-[var(--surface)]/95 backdrop-blur border border-[var(--border)] px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text)] inline-flex items-center gap-2 shadow-sm">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--blue-text)]" />
              Locating workforce hubs...
            </div>
          )}

          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={{ lat: 21.1458, lng: 79.0882 }}
            defaultZoom={5}
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            {cityPins.map((pin) => (
              <CityHubMarker
                key={pin.cityKey}
                pin={pin}
                role={role}
                isSelected={pin.cityKey === selectedCityKey}
                canRoute={Boolean(originPin)}
                onSelect={() => setSelectedCityKey(pin.cityKey)}
                onClose={() => setSelectedCityKey(null)}
                onComputeRoute={() =>
                  setRouteTarget({
                    label: pin.label,
                    position: pin.position,
                  })
                }
              />
            ))}

            {originPin && (
              <AdvancedMarker position={originPin.position} title={`Origin: ${originPin.label}`}>
                <Pin background="#d97706" borderColor="#92400e" glyphColor="#ffffff" glyphText="A" />
              </AdvancedMarker>
            )}

            <RouteOverlay
              origin={originPin ? originPin.position : null}
              destination={routeTarget ? routeTarget.position : null}
              destinationLabel={routeTarget?.label || ''}
              travelMode={travelMode}
              onSummaryChange={(summary, errMsg, loading) => {
                setRouteSummary(summary);
                setRouteError(errMsg);
                setRouteLoading(loading);
              }}
            />
          </GoogleMap>
        </div>

        {/* City Directory Sidebar */}
        <div className="lg:col-span-4 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col h-[460px]">
          <h3 className="font-display text-sm font-bold text-[var(--text)] pb-3 border-b border-[var(--border)]">
            Plotted Cities ({cityPins.length})
          </h3>
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border)] mt-2">
            {cityPins.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {resolvingCities
                  ? 'Resolving hub coordinates...'
                  : 'No active city hubs found yet.'}
              </p>
            ) : (
              cityPins.map((pin) => {
                const isSelected = pin.cityKey === selectedCityKey;
                return (
                  <div
                    key={pin.cityKey}
                    className={`py-3 px-2 rounded-lg transition-colors ${
                      isSelected ? 'bg-[var(--blue-tint)]' : 'hover:bg-[var(--surface-2)]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCityKey(pin.cityKey);
                        if (map) {
                          map.panTo(pin.position);
                          map.setZoom(10);
                        }
                      }}
                      className="w-full text-left space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[var(--text)] truncate">{pin.label}</p>
                        <span className="font-mono text-[11px] font-semibold text-[var(--blue-text)] shrink-0">
                          {pin.jobs.length} jobs
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {pin.jobs
                          .slice(0, 2)
                          .map((j) => j.tradeCategory)
                          .join(' · ') || 'Registered talent city'}
                      </p>
                    </button>

                    {originPin && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCityKey(pin.cityKey);
                          setRouteTarget({
                            label: pin.label,
                            position: pin.position,
                          });
                        }}
                        className="mt-2 text-[11px] font-semibold text-[var(--blue-text)] hover:underline inline-flex items-center gap-1"
                      >
                        <Navigation className="w-3 h-3" />
                        Route from {originPin.label}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <p className="pt-2 border-t border-[var(--border)] text-[10px] text-[var(--text-muted)]">
            Map coordinates & commute routes powered by Google Maps Platform.
          </p>
        </div>
      </div>
    </div>
  );
}

export function WorkforceMapView(props: InnerMapProps) {
  if (!MAPS_API_KEY) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center space-y-2">
        <MapPin className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-60" />
        <p className="text-sm font-semibold text-[var(--text)]">Google Maps API Key Not Configured</p>
        <p className="text-xs text-[var(--text-muted)]">
          Set <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in Secrets to enable the
          interactive workforce map.
        </p>
      </div>
    );
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
      <WorkforceMapCanvas {...props} />
    </APIProvider>
  );
}
