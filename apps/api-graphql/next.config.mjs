import { composePlugins, withNx } from '@nx/next';

/**
 * @type {import('@nx/next/plugins/with-nx').WithNxOptions}
 **/
const nextConfig = {
  // Keep `next dev` from writing its agent blocks into this repo's AGENTS.md files.
  agentRules: false,
  experimental: { agentUpgrade: false },
  nx: {},
};

const plugins = [withNx];

export default composePlugins(...plugins)(nextConfig);
