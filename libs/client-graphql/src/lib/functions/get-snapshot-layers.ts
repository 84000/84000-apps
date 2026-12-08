import { permissionDeniedOr, type GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { SnapshotLayerCatalog } from '../generated/schema';

export type {
  SnapshotFormatOption,
  SnapshotLayerCatalog,
  SnapshotLayerInfo,
  SnapshotPreset,
} from '../generated/schema';

const SNAPSHOT_LAYERS = graphql(`
  query SnapshotLayers {
    snapshotLayers {
      layers {
        name
        description
        permission
        granted
        scope
        sources
        typicalSize
        prebuilt
        tibetanFormats
        options
      }
      presets {
        name
        description
        layers
      }
      formats {
        name
        description
        values
        supported
        default
      }
      maxBundleBytes
    }
  }
`);

export type GetSnapshotLayersResult =
  | { catalog: SnapshotLayerCatalog; error: null }
  | { catalog: null; error: string };

/**
 * Every layer a snapshot bundle can hold, with its options, whether the client
 * may have it, the presets and the bundle-wide formats. Never throws: failures
 * come back as `error`.
 */
export async function getSnapshotLayers({
  client,
  signal,
}: {
  client: GraphQLClient;
  signal?: AbortSignal;
}): Promise<GetSnapshotLayersResult> {
  try {
    const response = await client.request(SNAPSHOT_LAYERS, undefined, {
      signal,
    });
    return { catalog: response.snapshotLayers, error: null };
  } catch (error) {
    console.error('Error getting snapshot layers:', error);
    return {
      catalog: null,
      error: permissionDeniedOr(
        error,
        'The snapshot layer list request failed.',
      ),
    };
  }
}
