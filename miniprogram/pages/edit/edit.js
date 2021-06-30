const config = require("../../config")
const TOTP = require('../../utils/totp')
let util = require('../../utils/util')
const baseUrl = config.baseUrl
Page({
    getAllToken: function () {

        return tokens
    },

    /**
     * 页面的初始数据
     */
    data: {
        index: '',
        issuer: '',
        account: '',
        token: {},
        issuerInput: false,
        accountInput: false,
        add:false
    },
    addToken: function () {
        let token = this.data.token

        let flag = this.checkTokenIsExist2(token);
        if (flag) {
            //已存在 不添加
            wx.showToast({
                title: '此秘钥已存在',
            })
            return;
        } else {
            //执行添加操作
            wx.request({
                url: config.baseUrl + '/mfa/addToken', //仅为示例，并非真实的接口地址
                data: {
                    openId: wx.getStorageSync("openId"),
                    mfa: token
                },
                method: "POST",
                header: {
                    'content-type': 'application/json' // 默认值
                },
                success(res) {
                    //把code存起来
                    console.log(res)
                    if (res.data.code != 0) {
                        wx.showToast({
                            title: '此秘钥添加失败，请重试',
                        })
                    } else {
                        wx.showToast({
                            title: '保存成功',
                            duration: 800
                        })
                        setTimeout(() => {
                            wx.redirectTo({
                                url: '/pages/index/index'
                            })
                        }, 1000)
                    }


                }
            })
        }
    },
    showToken: function (secret,account) {
        let issuer = ""
        this.setData({
            issuer: issuer,
            account: account,
            add:true,
            token:{
                issuer,  
                account,
                secret,
                logo_url: '../../static/logo/github.png'
            }
        })
        let me = this
        if (!secret || !account) {
            wx.showModal({
                title: '错误',
                content: '不是合法的 TOTP 码',
                showCancel: false,
            });
            return;
        } else if (null == TOTP.now(secret)) {
            wx.showModal({
                title: '错误',
                content: 'secret 不合法',
                showCancel: false,
            });
            return;
        }
        let token = {
            secret: secret,
            issuer: issuer,
            account: account,
            logo_url: '../../static/logo/github.png'
        }

        let flag = this.checkTokenIsExist2(token);
        if (flag) {
            //已存在 不添加
            wx.showToast({
                title: '此秘钥已存在',
            })
            setTimeout(() => {
                wx.redirectTo({
                    url: '/pages/index/index'
                })
            }, 1000)
        } 


    },
    /**
     * 生命周期函数--监听页面加载
     */
    updateToken: function (token) {
        wx.request({
            url: baseUrl + '/mfa/editToken', //仅为示例，并非真实的接口地址
            data: {
                openId: wx.getStorageSync("openId"),
                mfa:token
            },
            method: "POST",
            header: {
                'content-type': 'application/json' // 默认值
            },
            success(res) {
                //把code存起来
                console.log(res)
                if (res.data.code != 0) {
                    wx.showToast({
                        title: '保存失败',
                        duration: 800
                    })
                } else {
                    wx.showToast({
                        title: '保存成功',
                        duration: 800
                    })
                    setTimeout(() => {
                        wx.redirectTo({
                            url: '/pages/index/index'
                        })
                    }, 1000)
                }
                
            }
        })
    },
    checkTokenIsExist2: function () {
        let flag = false
        wx.request({
            url: config.baseUrl + '/mfa/checkTokenExist', //仅为示例，并非真实的接口地址
            data: {
                openId: wx.getStorageSync("openId"),
                mfa: this.data.token
            },
            method: "POST",
            header: {
                'content-type': 'application/json' // 默认值
            },
            success(res) {
                if (res.data.code == 0) {
                    flag = true
                }
            }
        })
        return flag;
    },
    onLoad: function (options) {
        console.log(options)
        let me = this
        if(options.add){
            let {secret,account} = options
            me.showToken(secret,account)
        } else {
            //编辑
            wx.request({
                url: baseUrl + '/mfa/getToken', //仅为示例，并非真实的接口地址
                data: {
                    openId: wx.getStorageSync("openId"),
                    _id:options._id
                },
                method: "POST",
                header: {
                    'content-type': 'application/json' // 默认值
                },
                success(res) {
                    let token = {}
                    if (res.data.code != 0) {
                        wx.showToast({
                          title: '获取失败',
                        })
                    } else {
                        token = res.data.obj
                    }
                    me.setData({
                        token,
                        issuer: token.issuer,
                        account: token.account
                    })
                }
            })
        }
        

    },
    /**
     * 输入框获得焦点 handle
     * @param event
     */
    focusHandle: function (event) {
        console.log(event,"event")
        const element = event.currentTarget.dataset.element
        console.log(this.data)
        if (element === 'issuer') {
            this.setData({
                issuerInput: true,
                issuer: event.detail.value
            })
        }
        if (element === 'account') {
            this.setData({
                accountInput: true,
                account: event.detail.value
            })
        }

    },
    /**
     * 输出框失去焦点 handle
     * @param event
     */
    blurHandle: function (event) {
        const element = event.currentTarget.dataset.element
        if (element === 'issuer') {
            this.setData({
                issuerInput: false,
                issuer: event.detail.value
            })
        }
        if (element === 'account') {
            this.setData({
                accountInput: false,
                account: event.detail.value
            })
        }
    },
    /**
     * 选择图片
     */
    chooseImage: function () {
        wx.chooseImage({
            count: 1,
            sourceType: ['album'],
            sizeType: ['original'],
            success: (res) => {
                let filePath = res.tempFilePaths[0]
                let isPng = this.isPng(filePath);
                if (isPng) {
                    let token = this.data.token;
                    token.logo_url = filePath;
                    this.setData({
                        token
                    })
                }
            }
        })
    },

    /**
     * 检查图片是否是 png 格式
     * @param path 图片的路径
     * @returns {boolean} 是 true 否 false
     */
    isPng: function (path) {
        const reg = /.+.png$/
        let result = path.match(reg);
        if (!result) {
            wx.showModal({
                title: '错误',
                content: '请选择透明背景的图片',
                showCancel: false,
            })
            return false;
        }
        return true;
    },
    /**
     * 保存更新
     */
    save: function () {


        let token = this.data.token;
        token.issuer = this.data.issuer;
        token.account = this.data.account;
        let add = this.data.add
        if(add) {
            this.addToken()
        } else{
        //此处更新数据库
        this.updateToken(token)
        }



    },
    cancel: function () {
        wx.navigateBack()
    },
    /**
     * 更新本地缓存
     * @param tokens
     * @returns {boolean}
     */
    updateTokenStorage: function (tokens) {
        if (!tokens) {
            return false;
        }
        wx.setStorage({
            key: 'tokens',
            data: tokens,
            fail: () => {
                return false;
            }
        });
        return true;
    },
    /**
     * 生命周期函数--监听页面初次渲染完成
     */
    onReady: function () {

    },

    /**
     * 生命周期函数--监听页面显示
     */
    onShow: function () {},

    /**
     * 生命周期函数--监听页面隐藏
     */
    onHide: function () {

    },

    /**
     * 生命周期函数--监听页面卸载
     */
    onUnload: function () {

    },

    /**
     * 页面相关事件处理函数--监听用户下拉动作
     */
    onPullDownRefresh: function () {

    },

    /**
     * 页面上拉触底事件的处理函数
     */
    onReachBottom: function () {

    },

    /**
     * 用户点击右上角分享
     */
    onShareAppMessage: function () {

    }
})