<script lang="ts">
	import { onMount, onDestroy } from 'svelte'
	import StockChart from '../lib/StockChart.svelte'

	let user_id = 'demo_user'
	let symbol = 'AAPL'
	let price: number | null = null
	let qty = 1
	let cashToAdd = 1000
	let portfolio: any = { user_id: '', cash: 0, holdings: [] }
	let history: any[] = []
	let quoteTimer: any

	// Use relative API root so the SvelteKit server routes are called
	const API_ROOT = '/api'

	async function fetchQuote() {
		try {
			const res = await fetch(`${API_ROOT}/quote?symbol=${encodeURIComponent(symbol)}`)
			if (!res.ok) throw new Error('quote error')
			const j = await res.json()
			price = j.price
		} catch (e) {
			price = null
		}
	}

	async function addFunds() {
		await fetch(`${API_ROOT}/funds`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ user_id, amount: Number(cashToAdd) })
		})
		await loadPortfolio()
	}

	async function doTrade(side: 'buy' | 'sell') {
		if (!symbol || qty <= 0) return
		const res = await fetch(`${API_ROOT}/trade`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ user_id, symbol, side, quantity: Number(qty) })
		})
		if (!res.ok) {
			const txt = await res.text()
			alert('Trade failed: ' + txt)
			return
		}
		await loadPortfolio()
		await loadHistory()
	}

	async function loadPortfolio() {
		try {
			const res = await fetch(`${API_ROOT}/portfolio?user_id=${encodeURIComponent(user_id)}`)
			if (!res.ok) throw new Error('portfolio error')
			portfolio = await res.json()
		} catch (e) {
			portfolio = { user_id: '', cash: 0, holdings: [] }
		}
	}

	async function loadHistory() {
		try {
			const res = await fetch(`${API_ROOT}/history?user_id=${encodeURIComponent(user_id)}`)
			if (!res.ok) throw new Error('history error')
			history = await res.json()
		} catch (e) {
			history = []
		}
	}

	onMount(() => {
		fetchQuote()
		loadPortfolio()
		loadHistory()
		quoteTimer = setInterval(fetchQuote, 5000)
	})

	onDestroy(() => {
		if (quoteTimer) clearInterval(quoteTimer)
	})
</script>

<main>
	<h1>모의 주식 투자 체험</h1>

	<section>
		<label>유저 ID: <input bind:value={user_id} /></label>
	</section>

	<section style="margin-top:1rem">
		<label>심볼: <input bind:value={symbol} /></label>
		<button on:click={fetchQuote}>가격 조회</button>
		<div>현재가: {price ?? '불러오는 중...'}</div>
		<!-- 차트 표시: 휠로 줌/스크롤, 드래그로 영역 확대 -->
		<div style="margin-top:1rem">
			<StockChart {symbol} />
		</div>
	</section>

	<section style="margin-top:1rem">
		<label>수량: <input type="number" min="0.0001" step="0.0001" bind:value={qty} /></label>
		<button on:click={() => doTrade('buy')}>Buy</button>
		<button on:click={() => doTrade('sell')}>Sell</button>
	</section>

	<section style="margin-top:1rem">
		<label>자금 추가: <input type="number" bind:value={cashToAdd} /></label>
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
</main>

<style>
	main { padding: 1rem; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue'; }
	input { margin-left: .5rem }
	table { border-collapse: collapse; margin-top: .5rem }
	th, td { border: 1px solid #ddd; padding: 6px 10px }
</style>
