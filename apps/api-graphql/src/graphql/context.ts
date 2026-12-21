import type { NextRequest } from 'next/server';
import {
  createServerClient,
  createTokenClient,
  getSession,
  hasPermission,
} from '@eightyfourthousand/data-access';
import {
  CONTENT_SOURCE_HEADER,
  contentSourceFromHeader,
  type ContentSource,
  type DataClient,
  type UserClaims,
  type UserRole,
} from '@eightyfourthousand/data-access';
import { jwtDecode } from 'jwt-decode';
import { createLoaders, type Loaders } from './loaders';

export interface GraphQLContext {
  req: NextRequest;
  supabase: DataClient;
  loaders: Loaders;
  /**
   * Which copy of the content this request resolves against, taken from the
   * `x-84000-content-source` header the calling app sets. Absent means
   * published: a caller that does not ask is treated as public.
   */
  source: ContentSource;
  session: {
    claims: UserClaims;
    userId: string;
    email: string;
  } | null;
}



export async function createContext(req: NextRequest): Promise<GraphQLContext> {
  const source = contentSourceFromHeader(req.headers.get(CONTENT_SOURCE_HEADER));

  // First, try to get session from Authorization header (for cross-domain requests)
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      const decoded = jwtDecode<{
        sub: string;
        email?: string;
        user_role?: UserRole;
      }>(token);

      // Create Supabase client with the access token
      const supabase = createTokenClient(token);

      const session = {
        claims: { role: decoded.user_role || 'reader' },
        userId: decoded.sub,
        email: decoded.email || '',
      };

      return {
        req,
        supabase,
        loaders: createLoaders(supabase, source),
        source,
        session,
      };
    } catch (error) {
      console.error('Failed to decode Authorization token:', error);
      // Fall through to cookie-based auth
    }
  }

  // Fallback: try cookie-based auth (for same-domain requests)
  const supabase = createServerClient({
    cookies: {
      getAll: () => {
        return req.cookies.getAll();
      },
      setAll: () => {
        // Response cookies are handled by the route handler
        // We can't set cookies here since we don't have access to the response yet
      },
    },
  });

  // Get session and extract claims
  const sessionData = await getSession({ client: supabase });

  const session = sessionData
    ? {
        claims: sessionData.claims,
        userId: sessionData.user.id,
        email: sessionData.user.email ?? '',
      }
    : null;

  return {
    req,
    supabase,
    loaders: createLoaders(supabase, source),
    source,
    session,
  };
}

/**
 * Helper to require authentication in resolvers
 * Throws GraphQL error if not authenticated
 */
export function requireAuth(ctx: GraphQLContext): NonNullable<GraphQLContext['session']> {
  if (!ctx.session) {
    throw new Error('Authentication required');
  }
  return ctx.session;
}

/**
 * Helper to require a specific role or higher
 * Role hierarchy: reader < scholar < manager < translator < editor < admin.
 * `manager` sits below `translator` because it holds no `editor.edit`.
 */
const ROLE_HIERARCHY: UserRole[] = ['reader', 'scholar', 'manager', 'translator', 'editor', 'admin'];

export function requireRole(ctx: GraphQLContext, requiredRole: UserRole): NonNullable<GraphQLContext['session']> {
  const session = requireAuth(ctx);
  const userRoleIndex = ROLE_HIERARCHY.indexOf(session.claims.role);
  const requiredRoleIndex = ROLE_HIERARCHY.indexOf(requiredRole);

  if (userRoleIndex < requiredRoleIndex) {
    throw new Error(`Insufficient permissions. Required role: ${requiredRole}`);
  }

  return session;
}

/**
 * Gates a mutation on `editor.read`.
 *
 * Returns the failure rather than throwing, so a resolver can answer with its
 * own result type and a client reads a refusal as data.
 */
export async function requireEditorReadPermission(ctx: GraphQLContext) {
  if (!ctx.session) {
    return {
      ok: false as const,
      error: 'Not authenticated',
    };
  }

  const permitted = await hasPermission({
    client: ctx.supabase,
    permission: 'editor.read',
  });

  if (!permitted) {
    return {
      ok: false as const,
      error: 'Permission denied: editor.read required',
    };
  }

  return { ok: true as const, session: ctx.session };
}

/**
 * Gates a mutation on `editor.edit`.
 *
 * Returns the failure rather than throwing, so a resolver can answer with its
 * own result type and a client reads a refusal as data.
 */
export async function requireEditorEditPermission(ctx: GraphQLContext) {
  if (!ctx.session) {
    return {
      ok: false as const,
      error: 'Not authenticated',
    };
  }

  const permitted = await hasPermission({
    client: ctx.supabase,
    permission: 'editor.edit',
  });

  if (!permitted) {
    return {
      ok: false as const,
      error: 'Permission denied: editor.edit required',
    };
  }

  return { ok: true as const, session: ctx.session };
}
