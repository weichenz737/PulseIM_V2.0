<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import RegistrationLayout from '@/components/RegistrationLayout.vue'
import { useRegisterStore } from '@/stores/register'
import { sendSmsCode } from '@/api/auth'
import { compressAvatarFile } from '@/utils/media'
import { registrationAvatars, registrationAvatarFile, defaultRegistrationAvatar, registrationAvatarStyle } from '@/utils/registrationAvatars'

const router = useRouter()
const route = useRoute()
const registerStore = useRegisterStore()

const phone = ref(registerStore.phone)
const avatarPreview = ref(registerStore.avatar || defaultRegistrationAvatar.src)
const sending = ref(false)
const preparingAvatar = ref(false)
let avatarSelection = 0

async function selectDefaultAvatar(avatar: typeof registrationAvatars[number]) {
  const selection = ++avatarSelection
  preparingAvatar.value = true
  try {
    const file = await registrationAvatarFile(avatar)
    if (selection !== avatarSelection) return
    avatarPreview.value = avatar.src
    registerStore.setAvatar(avatar.src, file)
  } catch (error) {
    if (selection === avatarSelection) showToast((error as Error).message)
  } finally {
    if (selection === avatarSelection) preparingAvatar.value = false
  }
}

async function onAvatarChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  if (!file.type.startsWith('image/')) {
    showToast('请选择图片文件')
    return
  }

  const selection = ++avatarSelection
  preparingAvatar.value = true
  try {
    const avatarFile = await compressAvatarFile(file)
    const result = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error('头像读取失败，请重试'))
      reader.readAsDataURL(avatarFile)
    })
    if (selection !== avatarSelection) return
    avatarPreview.value = result
    registerStore.setAvatar(result, avatarFile)
  } catch (error) {
    if (selection === avatarSelection) showToast((error as Error).message || '头像处理失败，请重试')
  } finally {
    if (selection === avatarSelection) preparingAvatar.value = false
  }
}

async function handleContinue() {
  if (sending.value || preparingAvatar.value) return
  if (!phone.value.trim() || phone.value.trim().length < 11) {
    showToast('请输入有效手机号')
    return
  }

  registerStore.setPhone(phone.value.trim())

  sending.value = true
  try {
    await sendSmsCode(phone.value.trim(), 'register')
    showToast('验证码已发送（开发环境固定 1234）')
    router.push({ path: '/register/code', query: accountFlowQuery() })
  } catch (e) {
    showToast((e as Error).message || '发送失败')
  } finally {
    sending.value = false
  }
}

function goLogin() {
  router.push({ path: '/login', query: accountFlowQuery() })
}

function accountFlowQuery(): Record<string, string> {
  const query: Record<string, string> = {}
  if (route.query.addAccount === '1') {
    query.addAccount = '1'
    if (typeof route.query.returnTo === 'string') query.returnTo = route.query.returnTo
  }
  return query
}
</script>

<template>
  <RegistrationLayout title="加入 Pulse" :step="1" @back="goLogin">
    <section class="avatar-section" aria-label="选择头像">
      <h2 class="avatar-title">设置头像</h2>
      <div class="avatar-row">
        <div class="avatar-options" role="group" aria-label="默认头像">
          <button
            v-for="avatar in [defaultRegistrationAvatar, ...registrationAvatars]"
            :key="avatar.id"
            type="button"
            class="avatar-option"
            :aria-label="avatar.label"
            :aria-pressed="avatarPreview === avatar.src"
            @click="selectDefaultAvatar(avatar)"
          >
            <span class="avatar-art" :style="registrationAvatarStyle(avatar)" />
            <span v-if="avatarPreview === avatar.src" class="avatar-check"><AppIcon name="check" :size="12" /></span>
          </button>
        </div>
        <label class="avatar-upload avatar-option" aria-label="上传头像">
          <input type="file" accept="image/*" hidden @change="onAvatarChange" />
          <img v-if="avatarPreview.startsWith('data:')" :src="avatarPreview" alt="已上传头像" />
          <template v-else><AppIcon name="add_photo_alternate" :size="24" /><span>上传头像</span></template>
        </label>
      </div>
    </section>
    <form class="registration-form" @submit.prevent="handleContinue">
      <div class="registration-field">
        <label for="register-phone">手机号</label>
        <div class="registration-control">
          <input id="register-phone" v-model="phone" type="tel" inputmode="tel" autocomplete="tel-national"
            enterkeyhint="go" maxlength="11" placeholder="请输入手机号" class="registration-input" />
        </div>
      </div>
      <AppButton variant="primary" type="submit" class="registration-submit" :disabled="sending || preparingAvatar">
        {{ sending ? '发送验证码中…' : '继续' }}
      </AppButton>
    </form>
    <footer class="login-hint">
      已有账号？<button type="button" @click="goLogin">登录</button>
    </footer>
  </RegistrationLayout>
</template>

<style scoped>
.avatar-section { min-width: 0; margin-bottom: 28px; }
.avatar-title { margin: 0 0 12px; font-size: var(--pulse-font-body); font-weight: 600; }
.avatar-row { display: flex; align-items: center; gap: 10px; }
.avatar-options {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  overflow-x: auto;
  padding: 4px 3px 10px;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
}
.avatar-option {
  position: relative;
  flex: 0 0 60px;
  width: 60px;
  height: 60px;
  padding: 3px;
  border: 2px solid transparent;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}
.avatar-art { display: block; width: 100%; height: 100%; border-radius: 50%; background-repeat: no-repeat; }
.avatar-upload {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border-radius: 16px;
  background: var(--pulse-primary-soft);
  color: var(--pulse-primary);
  font-size: 10px;
}
.avatar-option[aria-pressed='true'] { border-color: var(--pulse-primary); }
.avatar-option img { width: 100%; height: 100%; border-radius: 12px; }
.avatar-check {
  position: absolute;
  right: -3px;
  bottom: -3px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 2px solid var(--pulse-surface-container);
  border-radius: 50%;
  background: var(--pulse-primary);
  color: #fff;
}
.login-hint { margin-top: 20px; text-align: center; font-size: var(--pulse-font-small); color: var(--pulse-text-secondary); }
.login-hint button { min-height: 44px; padding: 0 6px; border: 0; background: transparent; color: var(--pulse-primary); font: inherit; font-weight: 600; }
</style>
