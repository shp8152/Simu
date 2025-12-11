<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import StockChart from '../../lib/StockChart.svelte';

	let user_id = 'sim_user';
	let symbol = 'AAPL';
	let price: number | null = null;
	let qty = 1;
	let cashToAdd = 1000;
	let portfolio: any = { user_id: '', cash: 0, holdings: [] };
	let history: any[] = [];
	let quoteTimer: any;
	let leaderboard: any[] = [];
	let chartRef: any = null;
	let favorites: string[] = [];
	let symbolList: { symbol: string; price: number | null; changePct: number | null; holdingQty: number }[] = [];
	let searchInput = '';
	let availableSymbols: { symbol: string; name?: string }[] = [];
	let suggestionsLoading = false;

	const API_ROOT = '/api';

	async function fetchQuote() {
		try {
			const res = await fetch(`${API_ROOT}/quote?symbol=${encodeURIComponent(symbol)}`);
			if (!res.ok) throw new Error('quote error');
			const j = await res.json();
			price = j.price;
		} catch (e) {
			price = null;
		}
	}

	async function fetchQuoteFor(sym: string) {
		try {
			const res = await fetch(`${API_ROOT}/quote?symbol=${encodeURIComponent(sym)}`);
			if (!res.ok) throw new Error('quote error');
			const j = await res.json();
			return j.price as number | null;
		} catch (e) {
			return null;
		}
	}

	async function addFunds() {
		const res = await fetch(`${API_ROOT}/funds`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ user_id, amount: Number(cashToAdd) }),
		});
		if (!res.ok) {
			const msg = await res.text();
			alert('자금 추가 실패: ' + msg);
		}
		await loadPortfolio();
		await loadLeaderboard();
	}

	async function doTrade(side: 'buy' | 'sell') {
		if (!symbol || qty <= 0) return;
		const res = await fetch(`${API_ROOT}/trade`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ user_id, symbol, side, quantity: Number(qty) }),
		});
		if (!res.ok) {
			const txt = await res.text();
			alert('Trade failed: ' + txt);
			return;
		}
		await loadPortfolio();
		await loadHistory();
		await loadLeaderboard();
		await refreshSymbolList();
	}

	async function loadPortfolio() {
		try {
			const res = await fetch(`${API_ROOT}/portfolio?user_id=${encodeURIComponent(user_id)}`);
			if (!res.ok) throw new Error('portfolio error');
			portfolio = await res.json();
			await refreshSymbolList();
		} catch (e) {
			portfolio = { user_id: '', cash: 0, holdings: [] };
		}
	}

	async function loadHistory() {
		try {
			const res = await fetch(`${API_ROOT}/history?user_id=${encodeURIComponent(user_id)}`);
			if (!res.ok) throw new Error('history error');
			history = await res.json();
		} catch (e) {
			history = [];
		}
	}

	async function loadLeaderboard(top = 0) {
		try {
			const qp = top > 0 ? `?top=${top}` : '';
			const res = await fetch(`${API_ROOT}/leaderboard${qp}`);
			if (!res.ok) throw new Error('leaderboard error');
			const j = await res.json();
			leaderboard = j.users || [];
		} catch (e) {
			leaderboard = [];
		}
	}

	function addFavorite(sym: string) {
		const s = sym.trim().toUpperCase();
		if (!s) return;
		if (!favorites.includes(s)) {
			favorites = [...favorites, s];
			refreshSymbolList();
		}
		symbol = s;
		searchInput = '';
		fetchQuote();
	}

	function removeFavorite(sym: string) {
		favorites = favorites.filter((x) => x !== sym);
		refreshSymbolList();
	}

	async function refreshSymbolList() {
		const list = [];
		for (const sym of favorites) {
			const current = await fetchQuoteFor(sym);
			const holding = portfolio.holdings?.find((h: any) => h.symbol === sym)?.quantity ?? 0;
			let changePct: number | null = null;
			try {
				const chartRes = await fetch(`${API_ROOT}/chart?symbol=${encodeURIComponent(sym)}&range=3`);
				if (chartRes.ok) {
					const data = await chartRes.json();
					const points = data?.data || [];
					if (points.length >= 2) {
						const prev = points[points.length - 2].close;
						const last = points[points.length - 1].close;
						if (prev && last) {
							changePct = ((last - prev) / prev) * 100;
						}
					}
				}
			} catch (_) {
				// ignore
			}
			list.push({ symbol: sym, price: current, changePct, holdingQty: holding });
		}
		symbolList = list;
	}

	onMount(() => {
		fetchQuote();
		loadPortfolio();
		loadHistory();
		loadLeaderboard();
		loadSymbols('A');
		quoteTimer = setInterval(fetchQuote, 5000);
	});

	onDestroy(() => {
		if (quoteTimer) clearInterval(quoteTimer);
	});

	async function loadSymbols(query: string) {
		if (!query.trim()) {
			availableSymbols = [];
			return;
		}
		try {
			suggestionsLoading = true;
			const res = await fetch(`${API_ROOT}/symbols?q=${encodeURIComponent(query)}&mode=tournament`);
			if (!res.ok) throw new Error('symbols error');
			const j = await res.json();
			availableSymbols = j.results || [];
		} catch (e) {
			availableSymbols = [];
		} finally {
			suggestionsLoading = false;
		}
	}

	$: if (searchInput.trim()) {
		loadSymbols(searchInput.trim());
	} else {
		availableSymbols = [];
	}

	$: filteredSuggestions = availableSymbols.slice(0, 8);
</script>

<main>
	<h1>진짜 모의 모드</h1>
	<p style="color:#666;">로그인 없이 바로 체험하세요.</p>
	<p><a href="/">← 홈으로</a></p>

	<section style="margin-top:1rem">
		<div style="display:flex; gap:1rem; align-items:flex-start;">
			<div style="width:240px; border:1px solid #ddd; border-radius:8px; padding:.5rem;">
				<h3 style="margin:0 0 .5rem 0;">즐겨찾기</h3>
				<div style="display:flex; gap:.4rem; margin-bottom:.5rem;">
					<input
						placeholder="심볼 검색/추가"
						bind:value={searchInput}
						on:keydown={(e) => {
							if (e.key === 'Enter') addFavorite(searchInput);
						}}
						style="flex:1;"
					/>
					<button on:click={() => addFavorite(searchInput)}>추가</button>
				</div>
				{#if suggestionsLoading}
					<div style="font-size:12px; color:#888; margin-bottom:.5rem;">검색 중...</div>
				{:else if filteredSuggestions.length > 0}
					<div style="border:1px solid #eee; border-radius:6px; max-height:180px; overflow:auto; margin-bottom:.5rem;">
						{#each filteredSuggestions as sug}
							<div
								on:click={() => addFavorite(sug.symbol)}
								style="padding:.35rem .5rem; cursor:pointer;"
							>
								<div style="font-weight:bold;">{sug.symbol}</div>
								{#if sug.name}
									<div style="font-size:11px; color:#777;">{sug.name}</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
				{#if symbolList.length === 0}
					<div style="font-size:12px; color:#777;">즐겨찾기에 종목을 추가하세요.</div>
				{/if}
				<div style="display:flex; flex-direction:column; gap:.4rem;">
					{#each symbolList as item}
						<div
							on:click={() => {
								symbol = item.symbol;
								fetchQuote();
							}}
							class={item.symbol === symbol ? 'symbol-active' : ''}
							style="text-align:left; border:1px solid #ccc; border-radius:6px; padding:.4rem; background:#fff; cursor:pointer;"
						>
							<div style="display:flex; justify-content:space-between; font-weight:bold;">
								<span>{item.symbol}</span>
								<span style={`color:${item.changePct != null ? (item.changePct >= 0 ? 'green' : 'crimson') : '#333'};`}>
									{item.price ?? '-'}
								</span>
							</div>
							<div style="display:flex; justify-content:space-between; font-size:12px; color:#555;">
								<span>보유 {item.holdingQty ?? 0}</span>
								<span style="color:{item.changePct && item.changePct < 0 ? 'crimson' : 'green'};">
									{item.changePct != null ? item.changePct.toFixed(2) + '%' : ''}
								</span>
							</div>
							<button
								on:click|stopPropagation={() => removeFavorite(item.symbol)}
								style="margin-top:.25rem; font-size:12px;">삭제</button
							>
						</div>
					{/each}
				</div>
			</div>

			<div style="flex:1;">
				<label>심볼: <input bind:value={symbol} /></label>
				<button on:click={fetchQuote}>가격 조회</button>
				<div>현재가: {price ?? '불러오는 중...'}</div>
				<div style="margin-top:1rem">
					<StockChart
						bind:this={chartRef}
						{symbol}
					/>
					<div style="margin-top:.5rem">
						<button on:click={() => chartRef?.resetView?.()}>배율 리셋</button>
					</div>
				</div>
			</div>
		</div>
	</section>

	<section style="margin-top:1rem">
		<label
			>수량: <input
				type="number"
				min="0.0001"
				step="0.0001"
				bind:value={qty}
			/></label
		>
		<button on:click={() => doTrade('buy')}>Buy</button>
		<button on:click={() => doTrade('sell')}>Sell</button>
	</section>

	<section style="margin-top:1rem">
		<label
			>자금 추가: <input
				type="number"
				bind:value={cashToAdd}
			/></label
		>
		<button on:click={addFunds}>추가</button>
	</section>

	<section style="margin-top:1rem">
		<h2>포트폴리오</h2>
		<div>현금: {portfolio.cash}</div>
		<table>
			<thead><tr><th>심볼</th><th>수량</th><th>평균가</th></tr></thead>
			<tbody>
				{#each portfolio.holdings as h}
					<tr>
						<td>{h.symbol}</td>
						<td>{h.quantity}</td>
						<td>{h.avg_price}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>

	<section style="margin-top:1rem">
		<h2>거래 내역 (최근)</h2>
		<ul>
			{#each history as it}
				<li>{it.timestamp} - {it.side} {it.quantity} {it.symbol} @ {it.price}</li>
			{/each}
		</ul>
	</section>

	<section style="margin-top:1rem">
		<h2>리더보드</h2>
		<table>
			<thead>
				<tr><th>순위</th><th>아이디</th><th>총자산</th><th>현금</th><th>보유가치</th><th>상태</th></tr>
			</thead>
			<tbody>
				{#each leaderboard as row, i}
					<tr>
						<td>{i + 1}</td>
						<td>{row.username}</td>
						<td>{row.netWorth?.toFixed(2)}</td>
						<td>{row.cash?.toFixed(2)}</td>
						<td>{row.holdingsValue?.toFixed(2)}</td>
						<td>{row.bankrupt ? '파산' : '정상'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<button
			style="margin-top:.5rem"
			on:click={() => loadLeaderboard(3)}>Top 3 보기 (새로고침)</button
		>
		<button
			style="margin-top:.5rem"
			on:click={() => loadLeaderboard()}>전체 보기</button
		>
	</section>
</main>

<style>
	main {
		padding: 1rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			Roboto,
			'Helvetica Neue';
	}
	input {
		margin-left: 0.5rem;
	}
	table {
		border-collapse: collapse;
		margin-top: 0.5rem;
	}
	th,
	td {
		border: 1px solid #ddd;
		padding: 6px 10px;
	}
	.symbol-active {
		border-color: #2c6bed !important;
		box-shadow: 0 0 0 1px #2c6bed33;
	}
</style>
