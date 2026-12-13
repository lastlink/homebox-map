<script setup lang="ts">
// Signs in with the member's HomeBox account; the map keeps HomeBox's session token in this browser.
import { ref } from 'vue'

defineProps<{ error: string; busy: boolean }>()
const emit = defineEmits<{ signIn: [email: string, password: string] }>()
const email = ref('')
const password = ref('')
function submit() {
  emit('signIn', email.value, password.value)
}
</script>

<template>
  <form class="sign-in" @submit.prevent="submit">
    <h2>Sign in with your HomeBox account</h2>
    <p class="why">The map shows what HomeBox has in each bin, so it uses the same account.</p>
    <label>Email <input v-model="email" type="email" autocomplete="username" required /></label>
    <label
      >Password <input v-model="password" type="password" autocomplete="current-password" required
    /></label>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button type="submit" :disabled="busy">Sign in</button>
  </form>
</template>

<style scoped>
.sign-in {
  max-width: 380px;
  margin: 40px auto;
  padding: 20px;
  border: 3px solid var(--ink);
  border-radius: 14px;
}
h2 {
  margin: 0 0 6px;
  font-size: 22px;
}
.why {
  margin: 0 0 14px;
  color: var(--mute);
}
label {
  display: block;
  margin: 0 0 12px;
  font-weight: 700;
}
input {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 8px 10px;
  font: inherit;
  border: 2px solid var(--ink);
  border-radius: 10px;
}
.error {
  color: var(--warn);
  margin: 0 0 12px;
}
button {
  padding: 9px 18px;
  border: 2px solid var(--ink);
  border-radius: 999px;
  background: var(--pick);
  font-weight: 700;
  cursor: pointer;
}
button:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
