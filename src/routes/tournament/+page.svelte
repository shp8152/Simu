<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { dev } from '$app/environment';
	import StockChart from '../../lib/StockChart.svelte';

	let user_id = '';
	let username = '';
	let password = '';
	let authed = false;
	let symbol = 'AAPL';
	let price: number | null = null;
	let qty = 1;
	let cashToAdd = 1000;
	let portfolio: any = { user_id: '', cash: 0, holdings: [] };
	let bankrupt = false;
	let history: any[] = [];
	let quoteTimer: any;
	let leaderboard: any[] = [];
	let dayOffset = 0;
	let symbolList: { symbol: string; price: number | null; changePct: number | null; holdingQty: number }[] = [];
	let availableSymbols: string[] = [];
	let chartRef: any = null;
let userDay: number | null = null;
let autoLoginTriggered = false;
let sessionChecked = false;
let dataMode: 'mock' | 'live' = 'mock'; // mock(토너먼트 데이터) / live(실시간)
const requestHeaders = () => {
	const h: Record<string, string> = {};
	if (dataMode === 'mock') h['x-mode'] = 'tournament';
	if (user_id) h['x-user-id'] = user_id;
	return h;
};

	// Use relative API root so the SvelteKit server routes are called
	const API_ROOT = '/api';
	const isTurnMode = true; // kept for UI; server controls behaviour via config

	async function fetchQuote() {
		try {
			const headers = requestHeaders();
			const qp = dataMode === 'mock' ? '&mode=tournament' : '';
			const res = await fetch(`${API_ROOT}/quote?symbol=${encodeURIComponent(symbol)}${qp}&user_id=${encodeURIComponent(user_id)}`, { headers });
			if (!res.ok) throw new Error('quote error');
			const j = await res.json();
			price = j.price;
		} catch (e) {
			price = null;
		}
	}

	async function fetchQuoteFor(sym: string) {
		try {
			const headers = requestHeaders();
			const qp = dataMode === 'mock' ? '&mode=tournament' : '';
			const res = await fetch(`${API_ROOT}/quote?symbol=${encodeURIComponent(sym)}${qp}&user_id=${encodeURIComponent(user_id)}`, { headers });
			if (!res.ok) throw new Error('quote error');
			const j = await res.json();
			return j.price as number | null;
		} catch (e) {
			return null;
		}
	}

	async function addFunds() {
		if (!authed) {
			alert('로그인 후 이용하세요.');
			return;
		}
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
		if (!authed) {
			alert('로그인 후 이용하세요.');
			return;
		}
		if (bankrupt) {
			alert('파산 상태에서는 거래할 수 없습니다.');
			return;
		}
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
	}

	async function loadPortfolio() {
		try {
			const res = await fetch(`${API_ROOT}/portfolio?user_id=${encodeURIComponent(user_id)}`);
			if (!res.ok) throw new Error('portfolio error');
			const p = await res.json();
			portfolio = p;
			bankrupt = !!p.bankrupt;
			userDay = p.day ?? null;
			await refreshSymbolList();
		} catch (e) {
			portfolio = { user_id: '', cash: 0, holdings: [] };
			bankrupt = false;
			userDay = null;
			symbolList = [];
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

	async function fetchDay() {
		try {
			const res = await fetch(`${API_ROOT}/day`);
			const j = await res.json();
			dayOffset = j.day ?? 0;
		} catch (e) {
			dayOffset = 0;
		}
	}

	async function loadSymbols() {
		try {
			const res = await fetch(`${API_ROOT}/symbols`);
			const j = await res.json();
			availableSymbols = j.symbols || [];
			await refreshSymbolList();
		} catch (e) {
			availableSymbols = [];
		}
	}

	async function nextDay() {
		try {
			if (!authed || !user_id) {
				alert('로그인 후 사용하세요.');
				return;
			}
			const res = await fetch(`${API_ROOT}/day`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ delta: 1 }),
			});
			if (!res.ok) throw new Error('advance failed');
			const j = await res.json();
			dayOffset = j.day ?? dayOffset + 1;
			// refresh everything to reflect new day
			await fetchQuote();
			await loadPortfolio();
			await loadHistory();
			await loadLeaderboard();
		} catch (e) {
			alert('다음날 이동 실패');
		}
	}

	async function signup() {
		if (!username || !password) {
			alert('아이디와 비밀번호를 입력하세요.');
			return;
		}
		const res = await fetch(`${API_ROOT}/auth/signup`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username, password }),
		});
		const j = await res.json();
		if (!res.ok) {
			alert(j.error || '가입 실패');
			return;
		}
		user_id = username;
		authed = true;
		await loadSymbols();
		await loadPortfolio();
		await loadHistory();
		await loadLeaderboard();
	}

	async function login() {
		if (!username || !password) {
			alert('아이디와 비밀번호를 입력하세요.');
			return;
		}
		const res = await fetch(`${API_ROOT}/auth/login`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username, password }),
		});
		const j = await res.json();
		if (!res.ok) {
			alert(j.error || '로그인 실패');
			return;
		}
		user_id = username;
		authed = true;
		sessionChecked = true;
		await loadSymbols();
		await loadPortfolio();
		await loadHistory();
		await loadLeaderboard();
		await refreshSymbolList();
	}

	async function logout() {
		try {
			await fetch(`${API_ROOT}/auth/logout`, { method: 'POST' });
		} catch (_) {
			// ignore
		} finally {
			authed = false;
			user_id = '';
			username = '';
			password = '';
			portfolio = { user_id: '', cash: 0, holdings: [] };
			history = [];
			symbolList = [];
			userDay = null;
		}
	}

	onMount(() => {
		loadSession();
		fetchDay();
		loadLeaderboard();
		loadSymbols();
		quoteTimer = setInterval(fetchQuote, 5000);
		// Dev convenience: auto-login with demomo/demomo
		if (dev && !authed && !autoLoginTriggered) {
			autoLoginTriggered = true;
			username = 'demomo';
			password = 'demomo';
			login();
		}
	});

	onDestroy(() => {
		if (quoteTimer) clearInterval(quoteTimer);
	});

	async function loadSession() {
		try {
			const res = await fetch(`${API_ROOT}/auth/me`);
			if (res.ok) {
				const j = await res.json();
				if (j.ok) {
					user_id = j.username;
					authed = true;
					userDay = j.day ?? null;
					await loadPortfolio();
					await loadHistory();
					await loadLeaderboard();
					await refreshSymbolList();
				}
			}
		} catch (_) {
			// ignore
		} finally {
			sessionChecked = true;
		}
	}

	async function refreshSymbolList() {
		if (!availableSymbols.length) return;
		const list = [];
		for (const sym of availableSymbols) {
			const current = await fetchQuoteFor(sym);
			const holding = portfolio.holdings?.find((h: any) => h.symbol === sym)?.quantity ?? 0;
			// compute simple day-over-day change using mock: compare last two points if available
			let changePct: number | null = null;
			try {
				const chartRes = await fetch(`${API_ROOT}/chart?symbol=${encodeURIComponent(sym)}&range=3&mode=tournament`, {
					headers: { 'x-mode': 'tournament' },
				});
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
</script>

<main>
	<h1>토너먼트 모드</h1>
	<p style="color:#666;">일일 턴제. 로그인 후 진행하세요.</p>
	<p><a href="/">← 홈으로</a></p>

	<section>
		<h3>로그인 / 가입</h3>
		<div style="display:flex; gap:.5rem; align-items:center; flex-wrap:wrap;">
			<label>아이디: <input bind:value={username} /></label>
			<label
				>비번: <input
					type="password"
					bind:value={password}
				/></label
			>
			<button on:click={login}>로그인</button>
			<button on:click={signup}>가입</button>
			{#if authed}
				<button on:click={logout}>로그아웃</button>
			{/if}
			{#if authed}
				<span style="font-weight:bold;">현재 사용자: {user_id} {bankrupt ? '(파산)' : ''}</span>
			{:else}
				<span>로그인 후 거래 가능합니다.</span>
			{/if}
		</div>
	</section>

	{#if authed}
		<section style="margin-top:1rem">
			<div style="display:flex; gap:1rem; align-items:flex-start;">
				<div style="width:220px; border:1px solid #ddd; border-radius:8px; padding:.5rem;">
					<h3 style="margin:0 0 .5rem 0;">종목 리스트</h3>
					<div style="display:flex; flex-direction:column; gap:.4rem;">
						{#each symbolList as item}
							<button
								on:click={() => {
									symbol = item.symbol;
									fetchQuote();
								}}
								class={item.symbol === symbol ? 'symbol-active' : ''}
								style="text-align:left; border:1px solid #ccc; border-radius:6px; padding:.4rem; background:#fff; cursor:pointer;"
							>
								<div style="display:flex; justify-content:space-between; font-weight:bold;">
									<span>{item.symbol}</span>
									<span>{item.price ?? '-'}</span>
								</div>
								<div style="display:flex; justify-content:space-between; font-size:12px; color:#555;">
									<span>보유 {item.holdingQty ?? 0}</span>
									<span style="color:{item.changePct && item.changePct < 0 ? 'crimson' : 'green'};">
										{item.changePct != null ? item.changePct.toFixed(2) + '%' : ''}
									</span>
								</div>
							</button>
						{/each}
					</div>
				</div>

				<div style="flex:1;">
					<label>심볼: <input bind:value={symbol} /></label>
					<div style="margin-top:.25rem;">
						<label
							><input
								type="radio"
								name="datamode"
								value="mock"
								bind:group={dataMode}
							/> 모의(토너먼트)</label
						>
						<label style="margin-left:1rem;"
							><input
								type="radio"
								name="datamode"
								value="live"
								bind:group={dataMode}
							/> 실시간</label
						>
					</div>
					<button on:click={fetchQuote}>가격 조회</button>
					{#if isTurnMode}
						<button on:click={nextDay}>다음날</button>
						<span style="margin-left:.5rem;">현재 턴: {dayOffset}일차 (기록: {userDay ?? '-'})</span>
					{:else}
						<span style="margin-left:.5rem;">시간 모드</span>
					{/if}
					<div>현재가: {price ?? '불러오는 중...'}</div>
					<!-- 차트 표시: 휠로 줌/스크롤, 드래그로 영역 이동 -->
					<div style="margin-top:1rem">
					{#key dayOffset}
						<StockChart
							bind:this={chartRef}
							{symbol}
							refreshToken={dayOffset}
							mode={dataMode === 'mock' ? 'tournament' : 'live'}
							userId={user_id}
						/>
					{/key}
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
					min="1"
					step="1"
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
			<div>현금: {portfolio.cash} {bankrupt ? '(파산 상태)' : ''}</div>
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
	{/if}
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
