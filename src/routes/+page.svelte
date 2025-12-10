<script lang="ts">
	import { goto } from '$app/navigation';

	const toTournament = () => goto('/tournament');
	const toSimulation = () => goto('/simulation');
</script>

<main>
	<h1>모드 선택</h1>
	<p style="color:#666;">원하는 모드를 선택하세요.</p>
	<div style="display:flex; gap:1rem; flex-wrap:wrap;">
		<button
			class="card"
			on:click={toTournament}
		>
			<h2>토너먼트</h2>
			<ul>
				<li>로그인 필요</li>
				<li>일일 턴제 / 다음날 버튼</li>
				<li>리더보드 경쟁</li>
			</ul>
		</button>
		<button
			class="card"
			on:click={toSimulation}
		>
			<h2>진짜 모의</h2>
			<ul>
				<li>로그인 없이 바로 체험</li>
				<li>실시간 차트/거래</li>
				<li>Top3/전체 리더보드 확인</li>
			</ul>
		</button>
	</div>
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
	ul {
		margin: 0;
		padding-left: 1.2rem;
		color: #444;
	}
	.card {
		flex: 1;
		min-width: 240px;
		text-align: left;
		border: 1px solid #ddd;
		padding: 1rem;
		border-radius: 8px;
		background: #fff;
		cursor: pointer;
	}
</style>
