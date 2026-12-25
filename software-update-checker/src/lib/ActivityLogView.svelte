<script lang="ts">
  import { openPath } from '@tauri-apps/plugin-opener';
  import Badge from '@tamacat/svelte-ui/Badge.svelte';
  import SimpleTable from '@tamacat/svelte-ui/SimpleTable.svelte';
  import Status from '@tamacat/svelte-ui/Status.svelte';
  import type { Column } from '@tamacat/svelte-ui/table';
  import { t, type MessageKey } from './i18n';
  import { formatDateTime, formatTime, timeZoneLabel } from './prefs.svelte';
  import type { DataSource, LogEntry, LogOutcome } from './types';

  let {
    entries,
    sources,
    disabledSources,
    logDir,
  }: { entries: LogEntry[]; sources: DataSource[]; disabledSources: string[]; logDir: string | null } = $props();

  const OUTCOME_KEY: Record<LogOutcome, MessageKey> = {
    network: 'log.outcome.network',
    cache: 'log.outcome.cache',
    blocked: 'log.outcome.blocked',
    error: 'log.outcome.error',
    info: 'log.outcome.info',
  };

  const OUTCOME_TONE = { network: 'accent', cache: 'muted', blocked: 'bad', error: 'bad', info: 'muted' } as const;

  let sourceFilter = $state('all');
  let outcomeFilter = $state<'all' | LogOutcome>('all');
  let query = $state('');

  const summary = $derived(
    sources.map((s) => {
      const mine = entries.filter((e) => e.source === s.id);
      const count = (o: LogOutcome) => mine.filter((e) => e.outcome === o).length;
      const networked = mine.filter((e) => e.outcome === 'network');
      const last = networked[networked.length - 1];
      return {
        source: s,
        enabled: !disabledSources.includes(s.id),
        network: count('network'),
        cache: count('cache'),
        blocked: count('blocked'),
        error: count('error'),
        bytes: mine.reduce((n, e) => n + (e.outcome === 'network' ? (e.bytes ?? 0) : 0), 0),
        last: last?.ts ?? null,
      };
    }),
  );

  type Summary = (typeof summary)[number];
  const summaryColumns = $derived<Column<Summary>[]>([
    { id: 'source', header: t('log.col.source'), text: (s) => s.source.name, cell: sourceCell, rowHeader: true, width: 300 },
    { id: 'host', header: t('log.col.host'), text: (s) => s.source.hosts.join(', ') || t('log.localMvn'), cell: hostCell },
    { id: 'status', header: t('detail.status'), text: (s) => (s.enabled ? t('log.enabled') : t('log.disabled')), cell: statusCell, width: 70 },
    { id: 'network', header: t('log.outcome.network'), text: (s) => String(s.network), cell: networkCell, width: 60 },
    { id: 'cache', header: t('log.outcome.cache'), text: (s) => String(s.cache), cell: cacheCell, width: 60 },
    { id: 'blocked', header: t('log.outcome.blocked'), text: (s) => String(s.blocked), cell: blockedCell, width: 60 },
    { id: 'error', header: t('log.outcome.error'), text: (s) => String(s.error), cell: errorCell, width: 60 },
    { id: 'received', header: t('log.col.received'), text: (s) => size(s.bytes), cell: receivedCell, width: 80 },
    { id: 'last', header: t('log.col.last'), text: (s) => (s.last ? formatTime(s.last) : '—'), cell: lastCell, width: 80 },
  ]);

  const shown = $derived(
    entries
      .filter((e) => sourceFilter === 'all' || e.source === sourceFilter || (sourceFilter === 'app' && e.kind === 'app'))
      .filter((e) => outcomeFilter === 'all' || e.outcome === outcomeFilter)
      .filter((e) => !query || `${e.url ?? ''} ${e.message ?? ''}`.toLowerCase().includes(query.toLowerCase()))
      .slice(-1000)
      .reverse(),
  );

  const sourceName = (id: string | null) => sources.find((s) => s.id === id)?.name ?? id ?? '';


  function size(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
</script>

{#snippet sourceCell(s: Summary)}<div title={s.source.purpose}><b>{s.source.name}</b><div class="muted small">{s.source.purpose}</div></div>{/snippet}
{#snippet hostCell(s: Summary)}<span class="mono small">{s.source.hosts.join(', ') || t('log.localMvn')}</span>{/snippet}
{#snippet statusCell(s: Summary)}<Status tone={s.enabled ? 'ok' : 'bad'}>{s.enabled ? t('log.enabled') : t('log.disabled')}</Status>{/snippet}
{#snippet num(value: number | string, warn = false)}<div class="num" class:warn>{value}</div>{/snippet}
{#snippet networkCell(s: Summary)}{@render num(s.network)}{/snippet}
{#snippet cacheCell(s: Summary)}{@render num(s.cache)}{/snippet}
{#snippet blockedCell(s: Summary)}{@render num(s.blocked, s.blocked > 0)}{/snippet}
{#snippet errorCell(s: Summary)}{@render num(s.error, s.error > 0)}{/snippet}
{#snippet receivedCell(s: Summary)}{@render num(size(s.bytes))}{/snippet}
{#snippet lastCell(s: Summary)}<span title={formatDateTime(s.last)}>{s.last ? formatTime(s.last) : '—'}</span>{/snippet}

<div class="log-view">
  <section class="log-summary">
    <p class="muted small">
      {t('log.intro')}
    </p>
    <div class="log-sources">
      <SimpleTable rows={summary} columns={summaryColumns}>{#snippet empty()}{/snippet}</SimpleTable>
    </div>
    <div class="log-file">
      <span class="muted small">{t('log.file')}</span>
      <span class="mono small break">{logDir ?? t('common.notSet')}</span>
      {#if logDir}<button onclick={() => logDir && openPath(logDir)}>{t('common.openFolder')}</button>{/if}
    </div>
  </section>

  <div class="filters">
    <select bind:value={sourceFilter} aria-label={t('log.col.source')}>
      <option value="all">{t('common.all')}</option>
      {#each sources as s}<option value={s.id}>{s.name}</option>{/each}
      <option value="app">{t('log.operations')}</option>
    </select>
    <select bind:value={outcomeFilter} aria-label={t('log.col.result')}>
      <option value="all">{t('log.allResults')}</option>
      {#each Object.entries(OUTCOME_KEY) as [k, key]}<option value={k}>{t(key)}</option>{/each}
    </select>
    <input type="search" placeholder={t('log.search')} bind:value={query} />
    <span class="muted">{t('common.count', { n: shown.length })}{shown.length === 1000 ? t('log.latest1000') : ''}</span>
  </div>

  <div class="table-wrap">
    <table class="log-table">
      <thead>
        <tr><th title={timeZoneLabel()}>{t('log.col.time')}</th><th>{t('log.col.source')}</th><th>{t('log.col.result')}</th><th>{t('log.col.content')}</th><th>{t('detail.status')}</th><th>{t('log.col.duration')}</th><th>{t('log.col.size')}</th></tr>
      </thead>
      <tbody>
        {#each shown as e, i (i)}
          <tr>
            <td class="mono small" title={formatDateTime(e.ts)}>{formatTime(e.ts)}</td>
            <td>{e.kind === 'app' ? t('log.operation') : sourceName(e.source)}</td>
            <td><Badge tone={OUTCOME_TONE[e.outcome]}>{t(OUTCOME_KEY[e.outcome])}</Badge></td>
            <td class="log-url">
              {#if e.url}<span class="mono small">{e.method} {e.url}</span>{/if}
              {#if e.message}<div class="small" class:muted={!!e.url}>{e.message}</div>{/if}
            </td>
            <td class="num">{e.status ?? ''}</td>
            <td class="num">{e.durationMs != null ? `${e.durationMs} ms` : ''}</td>
            <td class="num">{e.bytes != null ? size(e.bytes) : ''}</td>
          </tr>
        {:else}
          <tr><td colspan="7" class="muted center">{t('log.empty')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
