<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { writable } from 'svelte/store';
  export let symbol: string;
  export let range: number | string = 'max'; // days or 'max' for full history

  let canvas: HTMLCanvasElement | null = null;
  let chart: any = null;
  let mounted = false;
  const dataStore = writable<{ time: string; close: number }[]>([]);
  let unsubscribe: (() => void) | null = null;
  let fullLabels: string[] = [];
  let fullValues: number[] = [];
  let viewStart = 0;
  let viewEnd = 0;
  let viewSize = 0;
  // let panMax = 0;
  let dragStartIdx: number | null = null;
  const MIN_VIEW = 10;
  const ZOOM_IN_FACTOR = 0.88;
  const ZOOM_OUT_FACTOR = 1.12;

  const formatYyMmDd = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yy}${mm}${dd}`;
  };

  const computePointRadius = (len: number) => {
    if (len > 200) return 0;
    if (len > 120) return 1;
    if (len > 60) return 2;
    return 3;
  };

  const setViewWindow = (start: number, end: number) => {
    const len = fullLabels.length;
    if (len === 0) return;
    const s = Math.max(0, Math.min(start, len - 1));
    const e = Math.max(s + 1, Math.min(end, len));
    viewStart = s;
    viewEnd = e;
    viewSize = viewEnd - viewStart;
    // panMax = Math.max(0, len - viewSize);
    updateChartData();
  };

  const updateChartData = () => {
    if (!chart) return;
    const sliceLabels = fullLabels.slice(viewStart, viewEnd);
    const sliceValues = fullValues.slice(viewStart, viewEnd);
    const revLabels = [...sliceLabels].reverse();
    const revValues = [...sliceValues].reverse();
    const pointRadius = computePointRadius(revValues.length);

    chart.data.labels = revLabels;
    chart.data.datasets[0].data = revValues;
    chart.data.datasets[0].pointRadius = pointRadius;
    chart.data.datasets[0].pointHoverRadius = Math.max(pointRadius, 3);
    chart.update();
  };

  const displayIdxToFullIdx = (displayIdx: number | null) => {
    if (displayIdx == null) return null;
    const sliceLen = viewEnd - viewStart;
    if (sliceLen <= 0) return null;
    const clamped = Math.max(0, Math.min(displayIdx, sliceLen - 1));
    return viewStart + (sliceLen - 1 - clamped);
  };

  const pixelToFullIdx = (evt: PointerEvent | WheelEvent | MouseEvent) => {
    if (!chart) return null;
    const rect = chart.canvas.getBoundingClientRect();
    const x = evt.clientX - rect.left;
    const scale = chart.scales?.x;
    if (!scale || typeof scale.getValueForPixel !== 'function') return null;
    const v = scale.getValueForPixel(x);
    const displayIdx = typeof v === 'number' ? Math.round(v) : chart.data.labels?.indexOf(String(v));
    return displayIdxToFullIdx(displayIdx);
  };

  const handlePointerDown = (evt: PointerEvent) => {
    dragStartIdx = pixelToFullIdx(evt);
  };

  const handlePointerUp = (evt: PointerEvent) => {
    const endIdx = pixelToFullIdx(evt);
    if (dragStartIdx != null && endIdx != null && dragStartIdx !== endIdx) {
      const s = Math.min(dragStartIdx, endIdx);
      const e = Math.max(dragStartIdx, endIdx) + 1;
      setViewWindow(s, e);
    }
    dragStartIdx = null;
  };

  // const panBy = (delta: number) => {
  //   if (fullLabels.length === 0 || viewSize === 0) return;
  //   const nextStart = Math.max(0, Math.min(viewStart + delta, fullLabels.length - viewSize));
  //   setViewWindow(nextStart, nextStart + viewSize);
  // };

  const zoomAtIdx = (centerIdx: number | null, factor: number) => {
    if (fullLabels.length === 0 || viewSize === 0) return;
    const center = centerIdx ?? Math.round(viewStart + viewSize / 2);
    const nextSize = Math.max(MIN_VIEW, Math.min(fullLabels.length, Math.round(viewSize * factor)));
    let nextStart = Math.round(center - nextSize / 2);
    let nextEnd = nextStart + nextSize;
    if (nextStart < 0) {
      nextEnd -= nextStart;
      nextStart = 0;
    }
    if (nextEnd > fullLabels.length) {
      const over = nextEnd - fullLabels.length;
      nextStart = Math.max(0, nextStart - over);
      nextEnd = fullLabels.length;
    }
    setViewWindow(nextStart, nextEnd);
  };

  const handleWheel = (evt: WheelEvent) => {
    if (!chart) return;
    evt.preventDefault();
    // // Vertical wheel -> zoom, horizontal -> pan
    // if (Math.abs(evt.deltaY) >= Math.abs(evt.deltaX)) {
    //   const factor = evt.deltaY > 0 ? ZOOM_OUT_FACTOR : ZOOM_IN_FACTOR;
    //   zoomAtIdx(pixelToFullIdx(evt), factor);
    // } else {
    //   const step = Math.max(1, Math.round((viewSize || 1) * (evt.deltaX / 300)));
    //   panBy(step);
    // }
    // Wheel only zooms; horizontal movement ignored
    const factor = evt.deltaY > 0 ? ZOOM_OUT_FACTOR : ZOOM_IN_FACTOR;
    zoomAtIdx(pixelToFullIdx(evt), factor);
  };

  async function load() {
    if (!symbol) return;
    try {
      const qp = typeof range === 'string' ? `range=${encodeURIComponent(range)}` : `range=${Number(range)}`;
      const res = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&${qp}`);
      if (!res.ok) {
        dataStore.set([]);
        return;
      }
      const j = await res.json();
      dataStore.set(j.data.map((d: any) => ({ time: d.time, close: d.close })));
    } catch (e) {
      dataStore.set([]);
    }
  }

  onMount(async () => {
    mounted = true;
    console.log('[StockChart] mounted, preparing chart...');
    try {
      console.log('[StockChart] importing Chart.js');
      const ChartModule = await import('chart.js/auto');
      const ChartCtor = (ChartModule && (ChartModule.default ?? (ChartModule.Chart ?? ChartModule)));
      if (!ChartCtor) {
        console.error('[StockChart] Chart constructor not found on imported module', ChartModule);
        return;
      }
      // wait for canvas context to be ready (handle timing/rendering delays)
      async function waitForCanvasContext(maxMs = 2000) {
        const start = performance.now();
        return new Promise<CanvasRenderingContext2D | null>((resolve) => {
          const tryGet = () => {
            if (canvas) {
              const c = canvas.getContext('2d');
              if (c) return resolve(c);
            }
            if (performance.now() - start > maxMs) return resolve(null);
            requestAnimationFrame(tryGet);
          };
          tryGet();
        });
      }

      const ctx = await waitForCanvasContext(2000);
      if (!ctx) {
        console.error('[StockChart] canvas context not available (after retries)');
        return;
      }

      unsubscribe = dataStore.subscribe((arr) => {
        fullLabels = arr.map((d) => formatYyMmDd(d.time));
        fullValues = arr.map((d) => d.close);

        if (fullLabels.length === 0) {
          viewStart = 0;
          viewEnd = 0;
          viewSize = 0;
          // panMax = 0;
          if (chart) {
            chart.data.labels = [];
            chart.data.datasets[0].data = [];
            chart.update();
          }
          return;
        }

        if (viewSize === 0 || viewEnd > fullLabels.length) {
          viewStart = 0;
          viewEnd = fullLabels.length;
          viewSize = viewEnd - viewStart;
          // panMax = 0;
        }
        if (viewStart >= fullLabels.length) {
          viewStart = 0;
          viewEnd = fullLabels.length;
          viewSize = viewEnd - viewStart;
        }


        const sliceLabels = fullLabels.slice(viewStart, viewEnd);
        const sliceValues = fullValues.slice(viewStart, viewEnd);
        const revLabels = [...sliceLabels].reverse();
        const revValues = [...sliceValues].reverse();
        const pointRadius = computePointRadius(revValues.length);

        if (!chart) {
          chart = new (ChartCtor as any)(ctx, {
            type: 'line',
            data: {
              labels: revLabels,
              datasets: [
                {
                  label: `${symbol} close`,
                  data: revValues,
                  borderColor: 'rgba(20,120,220,1)',
                  backgroundColor: 'rgba(20,120,220,0.2)',
                  tension: 0.15,
                  pointRadius,
                  pointHoverRadius: Math.max(pointRadius, 3),
                },
              ],
            },
            options: {
              responsive: true,
              scales: {
                // Show newest data on the right by reversing the x-axis
                x: {
                  display: true,
                  reverse: true,
                  ticks: { maxRotation: 0, autoSkip: true, mirror: true },
                },
                y: { display: true, position: 'right' },
              },
            },
          });
          if (canvas) {
            canvas.addEventListener('pointerdown', handlePointerDown);
            canvas.addEventListener('pointerup', handlePointerUp);
            canvas.addEventListener('wheel', handleWheel, { passive: false });
          }
        } else {
          chart.data.labels = revLabels;
          chart.data.datasets[0].data = revValues;
          chart.data.datasets[0].pointRadius = pointRadius;
          chart.data.datasets[0].pointHoverRadius = Math.max(pointRadius, 3);
          chart.update();
        }
      });

      // cleanup will be handled by top-level onDestroy
    } catch (e) {
      console.error('[StockChart] unexpected error', e);
    }
  });

  onDestroy(() => {
    try {
      if (canvas) {
        canvas.removeEventListener('pointerdown', handlePointerDown);
        canvas.removeEventListener('pointerup', handlePointerUp);
        canvas.removeEventListener('wheel', handleWheel);
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (chart) {
        chart.destroy();
        chart = null;
      }
    } catch (e) {
      console.error('[StockChart] error during cleanup', e);
    }
  });

  // Reload when symbol or range changes (after mount to avoid SSR fetch)
  $: if (mounted && symbol && range !== undefined) load();
</script>

<div style="width:100%; max-width:900px;">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  canvas { width: 100%; height: 320px; }
</style>
