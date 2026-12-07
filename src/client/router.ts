import { useEffect, useState } from 'react';
import type { Route } from './types.js';

/** Parses `#/page/...` hash URLs. Unknown hashes fall back to the dashboard. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [page, a, b] = parts;
  switch (page) {
    case 'projects':
      return { page: 'projects' };
    case 'builder':
      return { page: 'builder', projectId: a, endpointId: b };
    case 'tester':
      return { page: 'tester', projectId: a };
    case 'mock':
      return { page: 'mock', projectId: a };
    case 'docs':
      return { page: 'docs', projectId: a };
    case 'settings':
      return { page: 'settings' };
    default:
      return { page: 'dashboard' };
  }
}

export function routeToHash(route: Route): string {
  switch (route.page) {
    case 'dashboard':
      return '#/dashboard';
    case 'projects':
      return '#/projects';
    case 'builder':
      if (!route.projectId) return '#/builder';
      return `#/builder/${encodeURIComponent(route.projectId)}${route.endpointId ? `/${encodeURIComponent(route.endpointId)}` : ''}`;
    case 'tester':
      return route.projectId ? `#/tester/${encodeURIComponent(route.projectId)}` : '#/tester';
    case 'mock':
      return route.projectId ? `#/mock/${encodeURIComponent(route.projectId)}` : '#/mock';
    case 'docs':
      return route.projectId ? `#/docs/${encodeURIComponent(route.projectId)}` : '#/docs';
    case 'settings':
      return '#/settings';
  }
}

export function navigate(route: Route | string): void {
  const hash = typeof route === 'string' ? route : routeToHash(route);
  if (window.location.hash === hash) return;
  window.location.hash = hash;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
