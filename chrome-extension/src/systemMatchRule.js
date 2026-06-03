const systemRuleMatchMap = {
    "fnos": {
        "logo": "res/logo/fnos.png",
        "name": "飞牛",
        "match": ["geekz.cn"]
    },
    "qanp": {
        "logo": "res/logo/qanp.png",
        "name": "威联通",
        "match": ["geekz.cn,qanp"]
    },
    "aliyun": {
        "logo": "res/logo/aliyun.png",
        "name": "阿里云",
        "match": ["aliyun.com", "alibaba.com"]
    },
    "github": {
        "logo": "res/logo/github.png",
        "name": "GitHub",
        "match": ["github.com"]
    },
    "gitlab": {
        "logo": "res/logo/gitlab.png",
        "name": "GitLab",
        "match": ["gitlab"]
    },
    "google": {
        "logo": "res/logo/google.png",
        "name": "Google",
        "match": ["google.com", "gmail.com", "googlemail.com"]
    },
    "microsoft": {
        "logo": "",
        "name": "Microsoft",
        "match": ["microsoft.com", "live.com", "outlook.com", "office365.com"]
    },
    "1panel": {
        "logo": "res/logo/1panel.png",
        "name": "iPanel",
        "match": ["1panel"]
    },
    "istore": {
        "logo": "res/logo/istore.png",
        "name": "iStore",
        "match": ["istore"]
    },
    "kodbox": {
        "logo": "res/logo/kodbox.png",
        "name": "可道云",
        "match": ["kodbox", "kodcloud"]
    },
    "kuboard": {
        "logo": "res/logo/kuboard.png",
        "name": "Kuboard",
        "match": ["kuboard"]
    },
};

if (typeof window !== 'undefined') {
    window.systemRuleMatchMap = systemRuleMatchMap;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = systemRuleMatchMap;
}
