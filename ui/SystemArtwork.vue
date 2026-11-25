<script setup lang="ts">
defineProps<{motif:string; mark:string}>();
</script>
<template>
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <g stroke="#303e50" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
      <g v-if="motif==='receipt'">
        <path fill="#fff2cc" d="M9 5h19v28l-4-2-4 2-4-2-4 2-3-2z"/>
        <path stroke="#b46c42" d="M13 11h11m-11 5h8m-8 5h10"/>
      </g>
      <g v-else-if="motif==='coins' || motif==='refund'">
        <path fill="#da874b" d="M6 18h23v8c0 8-23 8-23 0z"/>
        <ellipse fill="#ffdd74" cx="17.5" cy="18" rx="11.5" ry="5"/>
        <path fill="#edac4f" d="M9 11h22v7c0 7-22 7-22 0z"/>
        <ellipse fill="#ffeb9a" cx="20" cy="11" rx="11" ry="5"/>
        <path stroke="#b97838" d="m17 11 6-1"/>
      </g>
      <g v-else-if="motif==='transfer'">
        <path fill="#68c6ba" d="M5 10h17V5l11 9-11 8v-5H5z"/>
        <path fill="#ffbf72" d="M34 23H17v-5L6 27l11 8v-5h17z"/>
      </g>
      <g v-else-if="motif==='calendar' || motif==='book'">
        <rect x="6" y="7" width="25" height="26" rx="4" fill="#fcf1cb"/>
        <template v-if="motif==='calendar'">
          <path fill="#e27e67" d="M6 11q0-4 4-4h17q4 0 4 4v5H6z"/>
          <path d="M12 5v5m13-5v5m-14 12h3m4 0h3m-10 5h3"/>
        </template>
        <template v-else>
          <path fill="#70bdb8" d="M6 11q0-4 4-4h2v26h-2q-4 0-4-4z"/>
          <path stroke="#bd8153" d="M17 14h9m-9 5h7"/>
        </template>
      </g>
      <g v-else-if="motif==='wallet'">
        <path fill="#f5ce73" d="m6 14 22-9 3 15H6z"/>
        <rect x="5" y="13" width="28" height="19" rx="4" fill="#a1cfbf"/>
        <path fill="#fbe4a8" d="M25 19h9v7h-9a3.5 3.5 0 0 1 0-7z"/>
      </g>
      <g v-else-if="motif==='ticket'" transform="rotate(-14 19 19)">
        <path fill="#f8d190" d="M4 11h29v6c-4 0-4 6 0 6v5H4v-5c4 0 4-6 0-6z"/>
        <path stroke="#c26951" d="M23 14v2m0 3v2m0 3v1m-14-8h9m-9 5h6"/>
      </g>
      <g v-else-if="motif==='balance'">
        <path d="M19 7v24m-7 1h15M6 13l26-4" fill="none"/>
        <path fill="#76c4be" d="m8 13-5 10h11zm21-3-5 10h11z"/>
      </g>
      <g v-else-if="motif==='bag'">
        <path fill="#f5b677" d="m8 13-2 19h25l-2-19z"/>
        <path fill="none" d="M13 15V9a5 5 0 0 1 10 0v6"/>
      </g>
      <g v-else>
        <rect x="7" y="15" width="24" height="17" rx="2" fill="#7fc8ba"/>
        <path fill="#ffdb83" d="M5 12h28v7H5zM16 12h6v20h-6z"/>
        <path fill="#f69c80" d="M19 12C3 13 9-3 19 12c9-14 15 0 0 0z"/>
      </g>
    </g>
    <circle cx="30" cy="29" r="8" fill="#324858" stroke="#fff3d6" stroke-width="1.4"/>
    <text x="30" y="33" text-anchor="middle" fill="white" font-family="system-ui,sans-serif" font-weight="bold" font-size="11">{{mark}}</text>
  </svg>
</template>
