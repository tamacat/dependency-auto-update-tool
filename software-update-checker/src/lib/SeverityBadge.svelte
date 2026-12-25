<script lang="ts">
  import type { Snippet } from 'svelte';
  import Badge from '@tamacat/svelte-ui/Badge.svelte';
  import type { Severity } from './types';

  /** 深刻度のラベル。Badge の赤は 1 段階なので、critical は塗りつぶして high と見分けられるようにする。 */
  let { severity, title, children }: { severity: Severity; title?: string; children: Snippet } = $props();

  const TONE = { critical: 'bad', high: 'bad', medium: 'warn', low: 'info', unknown: 'muted' } as const;
</script>

<span class={severity} {title}><Badge tone={TONE[severity]}>{@render children()}</Badge></span>

<style>
  .critical :global(.badge) {
    background: var(--bad);
    color: var(--surface);
  }
</style>
