<template>
  <KotlinView />
</template>

<script setup lang="ts">
import KotlinView from './views/KotlinView.vue';
</script>

<style>
html,
body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--aicode-page-bg, var(--aicode-bg, #f4f5f7));
  -webkit-text-size-adjust: 100%;
}
</style>
