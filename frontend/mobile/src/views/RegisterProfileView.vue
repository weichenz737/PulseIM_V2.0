<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast, showLoadingToast, closeToast } from 'vant'
import RegistrationLayout from '@/components/RegistrationLayout.vue'
import LegalTextDialog from '@/components/LegalTextDialog.vue'
import { useRegisterStore } from '@/stores/register'
import { useUserStore } from '@/stores/user'
import { register } from '@/api/auth'
import { fetchNicknameConfig } from '@/api/nicknameConfig'
import { uploadChatFile, resolveFileUrl } from '@/api/file'
import { updateUserProfile } from '@/api/contact'
import { registrationAvatarServerUrl } from '@/utils/registrationAvatars'
import type { SystemTextKey } from '@/api/systemText'

const router = useRouter()
const route = useRoute()
const registerStore = useRegisterStore()
const userStore = useUserStore()

const nickname = ref(registerStore.nickname)
const password = ref(registerStore.password)
const confirmPassword = ref('')
const showPassword = ref(false)
const showConfirmPassword = ref(false)
const agreeTerms = ref(false)
const loading = ref(false)
const legalDialog = ref<InstanceType<typeof LegalTextDialog>>()
const nicknameMaxLength = ref(20)

onMounted(() => {
  void fetchNicknameConfig().then((config) => {
    nicknameMaxLength.value = Number(config.userNicknameMaxLength) || 20
  }).catch(() => undefined)
  if (!registerStore.phone || !registerStore.code) {
    router.replace('/register')
  }
})

async function handleComplete() {
  if (loading.value) return
  if (!nickname.value.trim()) {
    showToast('请输入昵称')
    return
  }
  if (!password.value || password.value.length < 6) {
    showToast('密码至少6位')
    return
  }
  if (password.value !== confirmPassword.value) {
    showToast('两次密码不一致')
    return
  }
  if (!agreeTerms.value) {
    showToast('请同意服务条款')
    return
  }

  registerStore.setProfile(nickname.value.trim(), password.value)
  loading.value = true
  showLoadingToast({ message: '注册中...', forbidClick: true })

  try {
    const builtInAvatar = registrationAvatarServerUrl(registerStore.avatar)
    let avatarUploadFailed = false
    const result = await register({
      phone: registerStore.phone,
      code: registerStore.code,
      nickname: nickname.value.trim(),
      password: password.value,
      avatarUrl: builtInAvatar,
    })
    // 先落登录态，才能上传头像（上传接口需鉴权）
    // 注册接口未设置头像时可能省略字段或返回 null；显式传空值，
    // 防止新增账号沿用切换前账号的头像。
    userStore.setUserInfo({
      ...result,
      avatar: result.avatar || '',
    })

    if (!builtInAvatar) try {
      const avatarFile = registerStore.avatarFile
      if (!avatarFile) throw new Error('所选头像已失效，请在个人资料中重试')
      showLoadingToast({ message: '上传头像...', forbidClick: true })
      const uploaded = await uploadChatFile(avatarFile)
      await updateUserProfile({ avatarUrl: uploaded.url })
      userStore.setUserInfo({ avatar: resolveFileUrl(uploaded.url) })
    } catch {
      // Account creation has already succeeded, so keep the authenticated session.
      avatarUploadFailed = true
    }

    closeToast()
    registerStore.reset()
    showToast(avatarUploadFailed ? '注册成功，所选头像未保存，请在个人资料中重试' : '注册成功')
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const returnTo =
      typeof route.query.returnTo === 'string' &&
      route.query.returnTo.startsWith('/') &&
      !route.query.returnTo.startsWith('//')
        ? route.query.returnTo
        : '/app/messages'
    await router.replace(returnTo)
  } catch (e) {
    closeToast()
    showToast((e as Error).message || '注册失败')
  } finally {
    loading.value = false
  }
}

function goBack() {
  const query: Record<string, string> = {}
  if (route.query.addAccount === '1') query.addAccount = '1'
  if (typeof route.query.returnTo === 'string') query.returnTo = route.query.returnTo
  registerStore.setProfile(nickname.value, password.value)
  void router.push({ path: '/register/code', query })
}

function openLegalText(key: SystemTextKey) {
  legalDialog.value?.open(key)
}
</script>

<template>
  <RegistrationLayout title="完善资料" :step="3" @back="goBack">
    <form class="registration-form" @submit.prevent="handleComplete">
      <div class="registration-field">
        <label for="register-nickname">昵称</label>
        <div class="registration-control">
          <input id="register-nickname" v-model="nickname" type="text" autocomplete="nickname"
            enterkeyhint="next" :maxlength="nicknameMaxLength" placeholder="请输入昵称" class="registration-input"
            @keydown.enter.prevent="($refs.passwordInput as HTMLInputElement)?.focus()" />
        </div>
      </div>
      <div class="registration-field">
        <label for="register-password">密码</label>
        <div class="registration-control">
          <input id="register-password" ref="passwordInput" v-model="password" :type="showPassword ? 'text' : 'password'"
            autocomplete="new-password" enterkeyhint="next" placeholder="请设置至少 6 位密码" class="registration-input"
            @keydown.enter.prevent="($refs.confirmInput as HTMLInputElement)?.focus()" />
          <button type="button" class="registration-password-toggle"
            :aria-label="showPassword ? '隐藏密码' : '显示密码'" :aria-pressed="showPassword"
            @pointerdown.prevent @click="showPassword = !showPassword"
          ><AppIcon :name="showPassword ? 'visibility_off' : 'visibility'" /></button>
        </div>
      </div>
      <div class="registration-field">
        <label for="register-confirm-password">确认密码</label>
        <div class="registration-control">
          <input id="register-confirm-password" ref="confirmInput" v-model="confirmPassword"
            :type="showConfirmPassword ? 'text' : 'password'" autocomplete="new-password" enterkeyhint="done"
            placeholder="请再次输入密码" class="registration-input"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
          <button type="button" class="registration-password-toggle"
            :aria-label="showConfirmPassword ? '隐藏确认密码' : '显示确认密码'" :aria-pressed="showConfirmPassword"
            @pointerdown.prevent @click="showConfirmPassword = !showConfirmPassword"
          ><AppIcon :name="showConfirmPassword ? 'visibility_off' : 'visibility'" /></button>
        </div>
      </div>
      <div class="terms-row">
        <input id="register-terms" v-model="agreeTerms" type="checkbox" class="terms-check" />
        <span>
          <label for="register-terms">我已阅读并同意</label>
          <button type="button" @click="openLegalText('service_terms')">服务条款</button>
          和<button type="button" @click="openLegalText('privacy_policy')">隐私政策</button>
        </span>
      </div>
      <AppButton variant="primary" type="submit" class="registration-submit" :disabled="loading">
        {{ loading ? '创建账号中…' : '创建账号' }}
      </AppButton>
    </form>
    <LegalTextDialog ref="legalDialog" />
  </RegistrationLayout>
</template>

<style scoped>
.terms-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-small);
  line-height: 1.8;
}
.terms-check {
  width: 20px;
  height: 20px;
  margin: 3px 0 0;
  flex-shrink: 0;
  accent-color: var(--pulse-primary);
}
.terms-row button {
  padding: 0 3px;
  border: 0;
  background: transparent;
  color: var(--pulse-primary);
  font: inherit;
}
</style>
