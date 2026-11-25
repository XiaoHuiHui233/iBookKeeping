<script setup lang="ts">
defineProps<{ code: string }>();
const star =
  "0,-3 .7,-1 2.9,-.9 1.2,.4 1.8,2.5 0,1.3 -1.8,2.5 -1.2,.4 -2.9,-.9 -.7,-1";
</script>
<template>
  <svg class="currency-flag" viewBox="0 0 30 30" aria-hidden="true">
    <template v-if="code === 'USD'">
      <rect width="30" height="30" fill="#fff" />
      <path
        v-for="i in 7"
        :d="`M0 ${(i - 1) * 4.62 + 1.15}h30`"
        stroke="#bf354b"
        stroke-width="2.31"
      />
      <rect width="15" height="16" fill="#344478" />
      <g fill="white" v-for="i in 5">
        <circle v-for="j in 5" :cx="j * 3 - (i % 2)" :cy="i * 3 - 1" r=".75" />
      </g>
    </template>
    <template v-else-if="code === 'TWD'">
      <rect width="30" height="30" fill="#df302b" />
      <text fill="white" text-anchor="middle" font-size="10" font-weight="700">
        <tspan x="15" y="14">中国</tspan>
        <tspan x="15" y="24">台湾</tspan>
      </text>
    </template>
    <template v-else-if="code === 'CNY'">
      <rect width="30" height="30" fill="#df302b" />
      <g fill="#ffda49">
        <polygon :points="star" transform="translate(9 10) scale(1.6)" />
        <polygon
          v-for="pos in ['15 4', '18 7', '18 11', '15 14']"
          :points="star"
          :transform="`translate(${pos}) scale(.52)`"
        />
      </g>
    </template>
    <template v-else-if="code === 'JPY' || code === 'KRW'">
      <rect width="30" height="30" fill="white" />
      <circle cx="15" cy="15" :r="code === 'JPY' ? 8 : 7" fill="#ce304a" />
      <g v-if="code === 'KRW'" transform="rotate(32 15 15)">
        <path
          d="M8 15a3.5 3.5 0 0 0 7 0 3.5 3.5 0 0 1 7 0 7 7 0 0 1-14 0"
          fill="#294c99"
        />
        <path
          d="M3 8v7m2-7v7m2-7v7m17 1v7m2-7v7m2-7v7M9 3h6M9 5h6M9 7h6m0 17h6m-6 2h6m-6 2h6"
          stroke="#252525"
          stroke-width="1.2"
        />
      </g>
    </template>
    <template v-else-if="code === 'HKD'">
      <rect width="30" height="30" fill="#db2733" />
      <path
        v-for="i in 5"
        :transform="`rotate(${72 * i} 15 15)`"
        d="M15 15C7 12 10 4 17 5c-4 2 3 6-2 10"
        fill="white"
      />
    </template>
    <template v-else-if="code === 'EUR'">
      <rect width="30" height="30" fill="#204495" />
      <polygon
        v-for="i in 12"
        :points="star"
        :transform="`translate(${15 + 9 * Math.sin((i * Math.PI) / 6)} ${15 - 9 * Math.cos((i * Math.PI) / 6)}) scale(.55)`"
        fill="#ffd94b"
      />
    </template>
    <template v-else-if="code === 'GBP' || code === 'AUD'">
      <rect width="30" height="30" fill="#233c79" />
      <g :transform="code === 'AUD' ? 'translate(0 2) scale(.55)' : ''">
        <path d="m-5 2 40 26m0-26L-5 28" stroke="white" stroke-width="5" />
        <path d="m-5 2 40 26m0-26L-5 28" stroke="#c93648" stroke-width="2" />
        <path d="M15 0v30M0 15h30" stroke="white" stroke-width="8" />
        <path d="M15 0v30M0 15h30" stroke="#c93648" stroke-width="4.5" />
      </g>
      <g v-if="code === 'AUD'" fill="white">
        <polygon
          v-for="pos in ['9 22', '22 7', '26 13', '19 16', '23 23']"
          :points="star"
          :transform="`translate(${pos}) scale(.7)`"
        />
      </g>
    </template>
    <template v-else-if="code === 'MOP'">
      <rect width="30" height="30" fill="#087966" />
      <path
        d="M15 20Q9 15 15 10q6 5 0 10m0 0Q7 20 6 13q7 0 9 7m0 0q2-7 9-7-1 7-9 7M6 21h18l-3 2H9z"
        fill="white"
      />
      <polygon
        v-for="i in 5"
        :points="star"
        :transform="`translate(${3 + 4 * i} ${6 + Math.abs(i - 3) * 1.5}) scale(.6)`"
        fill="#ffda49"
      />
    </template>
    <template v-else-if="code === 'AED'">
      <rect width="30" height="10" fill="#178852" />
      <rect y="10" width="30" height="10" fill="white" />
      <rect y="20" width="30" height="10" fill="#181818" />
      <rect width="9" height="30" fill="#df3540" />
    </template>
    <template v-else>
      <rect width="30" height="30" fill="#44586d" />
      <text x="15" y="19" text-anchor="middle" fill="white" font-size="10">
        {{ code }}
      </text>
    </template>
  </svg>
</template>
<style scoped>
.currency-flag {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  overflow: hidden;
  flex: none;
}
</style>
