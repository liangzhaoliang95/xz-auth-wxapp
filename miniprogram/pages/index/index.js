const TOTP = require('../../utils/totp')
const util = require('../../utils/util')
const { baseUrl } = require('../../config')

function request(path, data = {}, authenticated = true) {
    return new Promise((resolve, reject) => {
        const options = {
            url: baseUrl + path,
            method: 'POST',
            data,
            timeout: 12000,
            success: resolve,
            fail: reject
        }
        if (authenticated) util.request(options)
        else wx.request(options)
    })
}

function successful(response) {
    return response.statusCode >= 200 && response.statusCode < 300 && response.data?.code === 0
}

function expired(response) {
    return response.statusCode === 401 || response.data?.code === 2
}

Page({
    data: {
        current_index: 0,
        tokens: [],
        countdown: 30,
        busy: false,
        synced: false,
        canSort: false,
        status: '',
        drag: null
    },

    onLoad() {
        if (!wx.getStorageSync('token')) return
        const cached = wx.getStorageSync('tokens')
        if (Array.isArray(cached)) this.showTokens(cached, false)
    },

    onShow() {
        this.updateCountdown()
        this.timer = setInterval(() => this.updateCountdown(), 1000)
        void this.refresh()
    },

    onHide() {
        clearInterval(this.timer)
        this.clearDrag()
    },

    onUnload() {
        this.onHide()
    },

    updateCountdown() {
        const elapsed = util.getSeconds() % 30
        const countdown = 30 - elapsed
        this.setData({ countdown, current_index: Math.floor(elapsed / 5) })
        if (countdown === 30) this.showTokens(this.data.tokens, this.data.synced)
    },

    showTokens(tokens, synced = true) {
        const list = tokens.map(token => ({
            ...token,
            code: typeof token.secret === 'string' && token.secret ? TOTP.now(token.secret) : ''
        }))
        const ids = list.map(token => token._id)
        const canSort = synced && ids.length > 1 &&
            ids.every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)) &&
            new Set(ids.map(id => id.toLowerCase())).size === ids.length
        this.setData({ tokens: list, synced, canSort })
    },

    clearSession() {
        wx.removeStorageSync('token')
        wx.removeStorageSync('tokens')
        wx.removeStorageSync('openId')
        this.showTokens([], false)
    },

    async login() {
        this.setData({ status: '正在登录微信…' })
        try {
            const { code } = await new Promise((resolve, reject) => wx.login({ success: resolve, fail: reject }))
            if (!code) throw new Error()
            const response = await request('/nc/doLogin', { code }, false)
            const token = response.data?.obj?.token
            if (!successful(response) || typeof token !== 'string' || !token) throw new Error()
            wx.setStorageSync('token', token)
        } catch {
            throw new Error('登录失败，请点「重新登录」重试')
        }
    },

    async getAllToken() {
        const hadToken = Boolean(wx.getStorageSync('token'))
        if (!hadToken) await this.login()
        this.setData({ status: '正在同步验证码…' })
        let response = await request('/mfa/getAllToken')
        if (hadToken && expired(response)) {
            this.clearSession()
            await this.login()
            this.setData({ status: '正在同步验证码…' })
            response = await request('/mfa/getAllToken')
        }
        if (expired(response)) {
            this.clearSession()
            throw new Error('登录状态无效，请点「重新登录」重试')
        }
        const tokens = response.data?.obj?.mfaList
        if (!successful(response) || !Array.isArray(tokens)) {
            throw new Error('获取验证码失败，请刷新重试')
        }
        wx.setStorageSync('tokens', tokens)
        this.showTokens(tokens)
    },

    async refresh(forceLogin = false) {
        if (this.data.busy || this.activeDrag) return
        this.setData({ busy: true, status: '正在同步验证码…' })
        wx.showNavigationBarLoading()
        try {
            if (forceLogin) this.clearSession()
            await this.getAllToken()
            this.setData({ status: '' })
        } catch (error) {
            this.setData({ status: error.message || '无法连接服务，请刷新重试' })
        } finally {
            this.setData({ busy: false })
            wx.hideNavigationBarLoading()
        }
    },

    onPullDownRefresh() {
        return this.refresh().finally(() => wx.stopPullDownRefresh())
    },

    refreshList() {
        return this.refresh()
    },

    forceLogin() {
        return this.refresh(true)
    },

    clickAdd() {
        if (this.data.busy || this.activeDrag || !this.data.synced) return
        wx.scanCode({
            scanType: ['qrCode'],
            success: ({ result }) => {
                const secret = util.getQueryByName(result, 'secret')
                const account = util.getAccount(result)
                if (!secret || !account) {
                    wx.showToast({ title: '二维码中没有有效密钥', icon: 'none' })
                    return
                }
                wx.navigateTo({ url: '/pages/edit/edit?add=true&secret=' + secret + '&account=' + account })
            }
        })
    },

    tokenOperation(event) {
        if (this.data.busy || this.activeDrag || !this.data.synced) return
        const index = event.currentTarget.dataset.index
        const token = this.data.tokens[index]
        if (!token?._id) return
        wx.showActionSheet({
            itemList: ['删除', '编辑'],
            success: ({ tapIndex }) => {
                if (tapIndex === 0) this.confirmDelete(token._id)
                if (tapIndex === 1) wx.navigateTo({ url: '/pages/edit/edit?index=' + index + '&_id=' + token._id })
            }
        })
    },

    confirmDelete(id) {
        wx.showModal({
            title: '删除密钥',
            content: '确定要删除这条密钥吗？',
            success: ({ confirm }) => {
                if (!confirm || this.data.busy || !this.data.synced) return
                const tokens = this.data.tokens.filter(token => token._id !== id)
                if (tokens.length === this.data.tokens.length) return
                void this.saveList('/mfa/delToken', { mfa: { _id: id } }, tokens, '已删除', '删除失败')
            }
        })
    },

    copyCode(event) {
        if (this.activeDrag) return
        const code = this.data.tokens[event.currentTarget.dataset.index]?.code
        if (code) wx.setClipboardData({ data: code })
    },

    async saveList(path, data, tokens, success, failure) {
        if (this.data.busy || !this.data.synced) return
        const previous = this.data.tokens
        this.setData({ busy: true, status: '正在保存…' })
        this.showTokens(tokens)
        try {
            let response
            try {
                response = await request(path, data)
            } catch {
                response = null
            }
            if (response && successful(response)) {
                wx.setStorageSync('tokens', this.data.tokens)
                this.setData({ status: success })
                return
            }
            if (response && expired(response)) {
                this.clearSession()
                await this.getAllToken()
                this.setData({ status: '已重新登录，请再操作一次' })
                return
            }
            if (response && (response.statusCode === 404 || response.statusCode === 405) && path === '/mfa/sortToken') {
                this.showTokens(previous)
                this.setData({ status: '服务端暂未提供排序接口' })
                return
            }
            if (response && response.statusCode < 500 && response.data?.code != null && response.data.code !== 5) {
                this.showTokens(previous)
                this.setData({ status: response.data.msg || failure })
                return
            }
            this.showTokens(previous, false)
            await this.getAllToken()
            this.setData({ status: '已同步服务端列表，请确认操作结果' })
        } catch {
            this.setData({ status: '无法确认保存结果，请刷新后重试' })
        } finally {
            this.setData({ busy: false })
        }
    },

    startDrag(event) {
        if (this.data.busy || !this.data.canSort || this.activeDrag || event.touches.length !== 1) return
        const touch = event.changedTouches[0]
        const index = event.currentTarget.dataset.index
        const drag = { identifier: touch.identifier, index, target: index, startY: touch.clientY, y: touch.clientY }
        this.activeDrag = drag
        wx.createSelectorQuery()
            .selectAll('.token-row').boundingClientRect()
            .select('.token-page').boundingClientRect()
            .select('.bottom-tabs').boundingClientRect()
            .selectViewport().scrollOffset()
            .exec(([rows, page, tabs, viewport]) => {
                if (this.activeDrag !== drag) return
                if (!rows?.[index] || !page || !viewport) {
                    this.clearDrag()
                    return
                }
                drag.row = rows[index]
                drag.scroll = viewport.scrollTop
                drag.offset = drag.startY - drag.row.top
                drag.midpoints = rows.map(row => row.top + row.height / 2 + drag.scroll)
                const windowHeight = wx.getSystemInfoSync().windowHeight
                drag.contentBottom = tabs ? tabs.top : windowHeight
                drag.maxScroll = Math.max(drag.scroll, page.bottom + drag.scroll - windowHeight)
                this.positionDrag()
                if (drag.released) this.completeDrag(drag)
            })
    },

    moveDrag(event) {
        const drag = this.activeDrag
        if (!drag) return
        const touch = event.changedTouches.find(touch => touch.identifier === drag.identifier)
        if (!touch) return
        drag.y = touch.clientY
        this.positionDrag()
    },

    holdSortHandle() {},

    positionDrag() {
        const drag = this.activeDrag
        if (!drag?.row || (!drag.moving && Math.abs(drag.y - drag.startY) < 6)) return
        drag.moving = true
        const top = drag.y - drag.offset
        const center = top + drag.row.height / 2 + drag.scroll
        let target = drag.index
        while (target > 0 && center <= drag.midpoints[target - 1]) target--
        while (target < drag.midpoints.length - 1 && center >= drag.midpoints[target + 1]) target++
        drag.target = target
        if (drag.released) return
        this.setData({ drag: { index: drag.index, target, top, left: drag.row.left, width: drag.row.width } })

        if (!drag.timer && this.dragScrollStep(drag)) {
            drag.timer = setInterval(() => {
                const step = this.dragScrollStep(drag)
                if (!step) {
                    clearInterval(drag.timer)
                    drag.timer = null
                    return
                }
                wx.pageScrollTo({ scrollTop: Math.max(0, Math.min(drag.maxScroll, drag.scroll + step)), duration: 0 })
            }, 32)
        }
    },

    dragScrollStep(drag) {
        const edge = 56
        if (drag.y < edge && drag.scroll > 0) return -Math.ceil((edge - drag.y) / 4)
        const bottom = drag.contentBottom - edge
        if (drag.y > bottom && drag.scroll < drag.maxScroll) return Math.ceil((drag.y - bottom) / 4)
        return 0
    },

    onPageScroll({ scrollTop }) {
        if (!this.activeDrag?.row) return
        this.activeDrag.scroll = scrollTop
        this.positionDrag()
    },

    endDrag(event) {
        const drag = this.activeDrag
        if (!drag) return
        const touch = event.changedTouches.find(touch => touch.identifier === drag.identifier)
        if (!touch) return
        drag.y = touch.clientY
        drag.released = true
        if (!drag.row && Math.abs(drag.y - drag.startY) >= 6) return
        this.positionDrag()
        this.completeDrag(drag)
    },

    completeDrag(drag) {
        this.clearDrag()
        if (!drag.moving || drag.index === drag.target) return
        const tokens = this.data.tokens.slice()
        const [token] = tokens.splice(drag.index, 1)
        tokens.splice(drag.target, 0, token)
        void this.saveList('/mfa/sortToken', { tokenIds: tokens.map(token => token._id) }, tokens, '已保存顺序', '排序保存失败')
    },

    clearDrag() {
        if (!this.activeDrag) return
        clearInterval(this.activeDrag.timer)
        this.activeDrag = null
        if (this.data.drag) this.setData({ drag: null })
    },

    onShareAppMessage() {}
})
