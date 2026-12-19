<script lang="ts">
  // Uses `export let` instead of $props() because svelte-french-toast only
  // accepts Svelte 4 style components as toast icons
  let className = 'w-10'
  export { className as class }
</script>

<i class="i-twemoji-warning {className}" aria-hidden="true"></i>
