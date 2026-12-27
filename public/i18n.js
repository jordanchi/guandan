"use strict";

const LANGUAGES = [
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
];

const RANK_LABELS = {
  1: "A",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

const DICT = {
  en: {
    brand: "Guandan",
    pageTitle: "Guandan",
    languageLabel: "Language",
    eyebrow: "Four players · two teams",
    lede: "Sit across from your partner, shed all 27 cards, and climb from 2 to Ace.",
    yourName: "Your name",
    namePlaceholder: "Player",
    chooseTeam: "Choose your team",
    team1: "Red",
    team2: "Blue",
    createTable: "Create table",
    codePlaceholder: "CODE",
    joinTable: "Join table",
    rulesSummary: "How a hand works",
    rulesBody:
      "Play counterclockwise. Follow with the same combination and a higher rank, or throw a bomb. Three passes end the trick. Hearts of the current level are wild. Teammates sit opposite.",
    levelLabel: "Level",
    leaveGame: "Leave game",
    layoutLabel: "View",
    modeStandard: "Standard",
    modeMobile: "Mobile",
    menuBtn: "Menu",
    closeMenu: "Close",
    languageLabel: "Language",
    gameLogTitle: "Game log",
    logEmpty: "No plays yet.",
    endGame: "End game",
    nowPrefix: "Now",
    phaseLobby: "lobby",
    phasePlaying: "playing",
    phaseTributePay: "tribute",
    phaseTributeReturn: "tribute return",
    phaseHandOver: "hand over",
    phaseMatchOver: "match over",
    waitingLobbyCenter: "Choose your team below. Empty seats become bots when the host starts.",
    tributePayCenter: "Tribute: give your highest non-wild card.",
    tributeCenter: "Tribute: return a card of 10 or lower.",
    leadCenter: "Lead any legal combination.",
    handOverCenter: "Hand over",
    matchOverCenter: "Match over",
    emptySeat: "Empty seat",
    botTag: "(bot)",
    partnerTag: "partner",
    awayTag: "away",
    cardsCount: "{count} cards",
    place1: "1st",
    place2: "2nd",
    place3: "3rd",
    place4: "4th",
    yourTeamBadge: "Your team",
    teamFullBadge: "Full",
    joinTeamBtn: "Join {team}",
    emptySlot: "Open seat",
    botDifficultyLabel: "Bot skill",
    botDiffEasy: "Easy",
    botDiffMedium: "Medium",
    botDiffHard: "Hard",
    passChip: "Pass",
    lastPlayBadge: "Last play",
    deselectBtn: "Deselect all",
    passBtn: "Pass",
    playBtn: "Play",
    giveTributeBtn: "Give tribute",
    returnCardBtn: "Return card",
    startMatchBtn: "Start match",
    nextHandBtn: "Next hand",
    statusLobby: "Waiting in the lobby. Players can pick Red or Blue before the host starts.",
    statusTributePay: "Select your tribute card to give.",
    statusTributeWait: "Waiting for tribute…",
    statusTributeReturn: "Select one card to return for tribute.",
    statusYourTurn: "Your turn.",
    statusOtherTurn: "{name} to play.",
    autoSkippingNotice: "No playable cards — auto-skipping your turn…",
    autoSkippedNotice: "No playable cards — your turn was auto-skipped.",
    statusHandOver: "Hand over. {name} finished first. Winners climbed {gain}.",
    statusHandOverTo: "Hand over. {name} finished first. {team} climbed {gain} to {level}.",
    statusHandOverStayedAce: "Hand over. {team} finished 1–4 and moves from {from} to {level}.",
    statusHandOverAceReset: "Hand over. {team} failed A3 and resets to level 2.",
    statusHandOverAceLead: "Hand over. {team} won the hand and plays {level} next.",
    statusHandOverAndAceAdvanced:
      "Hand over. {team} climbed {gain} to {level}; {aceTeam} moves from {from} to {aceLevel}.",
    statusHandOverAndAceReset:
      "Hand over. {team} climbed {gain} to {level}; {aceTeam} failed A3 and resets to level 2.",
    statusHandOverAceLeadAndAceAdvanced:
      "Hand over. {team} plays {level} next; {aceTeam} moves from {from} to {aceLevel}.",
    statusHandOverAceLeadAndAceReset:
      "Hand over. {team} plays {level} next; {aceTeam} failed A3 and resets to level 2.",
    statusHandOverSimple: "Hand over.",
    statusMatchWon: "Your team won the match.",
    statusMatchLost: "The other team won the match.",
    statusMatchWonOn: "Your team won the match on {level}!",
    statusMatchLostOn: "The other team won the match on {level}.",
    tributeGivenTitle: "Tribute given",
    tributeDoubleTitle: "Double tribute given",
    tributeResistedTitle: "Tribute resisted",
    tributeResistedDetail: "{names} held both Red Jokers",
    tributePendingPay: "Paying tribute…",
    tributeReturnedLabel: "Returned",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    connectionHiccup: "Connection hiccup — reconnecting…",
    cannotConnect: "Could not connect to the table server.",
    cannotReach: "Could not reach the table server. Please try again.",
    leftGameNotice: "You left the game.",
    hostEndedNotice: "The host ended the game.",
    tableClosedNotice: "The table is no longer open.",
    blackJoker: "Black Joker",
    redJoker: "Red Joker",
    comboSingle: "Single {rank}",
    comboPair: "Pair of {rank}s",
    comboTriple: "Triple {rank}s",
    comboFullHouse: "Full house {rank}s",
    comboStraight: "Straight to {rank}",
    comboTube: "Tube to {rank}",
    comboPlate: "Plate to {rank}",
    comboBomb: "{size}-card bomb of {rank}s",
    comboStraightFlush: "Straight flush to {rank}",
    comboJokerBomb: "Joker bomb",
    logJoinedTeam: "{name} joined {team}.",
    logSwitchedTeam: "{name} switched to {team}.",
    logLeftTable: "{name} left the table.",
    logLeftGameBot: "{name} left the game. {botName} took over.",
    logDisconnected: "{name} disconnected.",
    logMatchStarted: "Match started. Both teams begin at level 2.",
    logHandDealt: "Hand {handNumber} dealt. Current level: {level}.",
    logLeadsFirstTrick: "{name} leads the first trick.",
    logTributeResisted: "Tribute resisted: a dweller held both red jokers. {name} leads.",
    logPaidTribute: "{from} paid tribute {card} to {to}.",
    logReturnedTribute: "{from} returned {card} to {to}.",
    logLeadsAfterTribute: "{name} leads after tribute.",
    logPlayed: "{name} played {combo}.",
    logFinished: "{name} finished {place}.",
    logPassed: "{name} passed.",
    logAutoPassed: "{name} had no playable cards and auto-passed.",
    logTakesLeadPartner: "{name} takes the lead for their partner.",
    logLeadsNextTrick: "{name} leads the next trick.",
    logTeamWonMatch: "{team} wins the match.",
    logTeamWonMatchOn: "{team} wins the match on {level}.",
    logStayedOnAce: "{team} finished first (1–4) and moves from {from} to {level}.",
    logAceFailedAttempt: "{team} failed {from} and moves to {level}.",
    logAceResetPartnerLast: "{team} finished first (1–4) on A3 and resets to level 2.",
    logAceResetLost: "{team} failed A3 and resets to level 2.",
    logTookAceLead: "{team} wins the hand and takes the lead for {level} next.",
    logTeamWonHand: "{team} wins the hand and rises {gain} to {level}.",
    logHostEnded: "The host ended the game.",
    errors: {},
  },

  "zh-CN": {
    brand: "掼蛋",
    pageTitle: "掼蛋",
    languageLabel: "语言",
    eyebrow: "四人两队 · 经典掼蛋",
    lede: "与队友对坐，率先出完27张牌，从打2一路升级到过A。",
    yourName: "你的昵称",
    namePlaceholder: "玩家",
    chooseTeam: "选择队伍",
    team1: "红队",
    team2: "蓝队",
    createTable: "创建房间",
    codePlaceholder: "房间码",
    joinTable: "加入房间",
    rulesSummary: "规则简介",
    rulesBody:
      "逆时针出牌。须跟同牌型且更大的牌，或出炸弹压制；连续三家过牌则赢得牌权。当前级牌的红桃为逢人配（百搭）。同队队友对坐。",
    levelLabel: "打级",
    leaveGame: "离开游戏",
    layoutLabel: "界面",
    modeStandard: "标准版",
    modeMobile: "手机版",
    menuBtn: "菜单",
    closeMenu: "关闭",
    languageLabel: "语言",
    gameLogTitle: "出牌记录",
    logEmpty: "暂无出牌记录。",
    endGame: "结束游戏",
    nowPrefix: "当前",
    phaseLobby: "等待中",
    phasePlaying: "出牌中",
    phaseTributePay: "进贡中",
    phaseTributeReturn: "还贡中",
    phaseHandOver: "本局结束",
    phaseMatchOver: "整场结束",
    waitingLobbyCenter: "在下方选择队伍，房主开局后空位将由机器人补齐。",
    tributePayCenter: "进贡：请选择你手中最大的非逢人配牌进贡。",
    tributeCenter: "还贡：请选择一张不大于10的非级牌。",
    leadCenter: "轮到领出，可出任意合法牌型。",
    handOverCenter: "本局结束",
    matchOverCenter: "比赛结束",
    emptySeat: "空位",
    botTag: "(机器人)",
    partnerTag: "队友",
    awayTag: "离线",
    cardsCount: "剩 {count} 张",
    place1: "头游",
    place2: "二游",
    place3: "三游",
    place4: "末游",
    yourTeamBadge: "你的队伍",
    teamFullBadge: "已满",
    joinTeamBtn: "加入{team}",
    emptySlot: "空位",
    botDifficultyLabel: "电脑难度",
    botDiffEasy: "简单",
    botDiffMedium: "普通",
    botDiffHard: "困难",
    passChip: "过牌",
    lastPlayBadge: "最新出牌",
    deselectBtn: "取消全选",
    passBtn: "过牌",
    playBtn: "出牌",
    giveTributeBtn: "进贡",
    returnCardBtn: "还贡",
    startMatchBtn: "开始对局",
    nextHandBtn: "下一局",
    statusLobby: "大厅等待中。开局前玩家可自由选择红队或蓝队。",
    statusTributePay: "请选择一张进贡牌。",
    statusTributeWait: "等待进贡/还贡…",
    statusTributeReturn: "请选择一张牌还贡。",
    statusYourTurn: "轮到你出牌。",
    statusOtherTurn: "等待 {name} 出牌。",
    autoSkippingNotice: "没有能管上的牌 — 即将自动过牌…",
    autoSkippedNotice: "没有能管上的牌 — 已自动为您过牌。",
    statusHandOver: "本局结束，{name} 获得头游，胜方升 {gain} 级。",
    statusHandOverTo: "本局结束，{name} 获得头游，{team} 升 {gain} 级至打 {level}。",
    statusHandOverStayedAce: "本局结束，{team} 获得头游但队友末游，从 {from} 进入 {level}。",
    statusHandOverAceReset: "本局结束，{team} 打 A3 未过，重置回打 2。",
    statusHandOverAceLead: "本局结束，{team} 赢下本局，下局坐庄打 {level}。",
    statusHandOverAndAceAdvanced:
      "本局结束，{team} 升 {gain} 级至打 {level}；{aceTeam} 未过 {from}，进入 {aceLevel}。",
    statusHandOverAndAceReset:
      "本局结束，{team} 升 {gain} 级至打 {level}；{aceTeam} 未过 A3，重置回打 2。",
    statusHandOverAceLeadAndAceAdvanced:
      "本局结束，{team} 下局坐庄打 {level}；{aceTeam} 未过 {from}，进入 {aceLevel}。",
    statusHandOverAceLeadAndAceReset:
      "本局结束，{team} 下局坐庄打 {level}；{aceTeam} 未过 A3，重置回打 2。",
    statusHandOverSimple: "本局结束。",
    statusMatchWon: "你的队伍赢得了整场比赛！",
    statusMatchLost: "对方队伍赢得了整场比赛。",
    statusMatchWonOn: "你的队伍在 {level} 过A成功，赢得整场比赛！",
    statusMatchLostOn: "对方队伍在 {level} 过A成功，赢得了整场比赛。",
    tributeGivenTitle: "进贡牌",
    tributeDoubleTitle: "双下进贡牌",
    tributeResistedTitle: "抗贡成功",
    tributeResistedDetail: "{names} 手握双大王",
    tributePendingPay: "等待进贡…",
    tributeReturnedLabel: "还贡",
    connecting: "正在连接…",
    reconnecting: "正在重连…",
    connectionHiccup: "网络波动，正在重连…",
    cannotConnect: "无法连接到服务器。",
    cannotReach: "暂时无法联系服务器，请重试。",
    leftGameNotice: "你已离开游戏。",
    hostEndedNotice: "房主结束了游戏。",
    tableClosedNotice: "该房间已关闭。",
    blackJoker: "小王",
    redJoker: "大王",
    comboSingle: "单张 {rank}",
    comboPair: "对子 {rank}",
    comboTriple: "三张 {rank}",
    comboFullHouse: "三带二 {rank}",
    comboStraight: "顺子至 {rank}",
    comboTube: "连对至 {rank}",
    comboPlate: "钢板至 {rank}",
    comboBomb: "{size}张炸弹 {rank}",
    comboStraightFlush: "同花顺至 {rank}",
    comboJokerBomb: "四大天王",
    logJoinedTeam: "{name} 加入了{team}。",
    logSwitchedTeam: "{name} 切换到了{team}。",
    logLeftTable: "{name} 离开了房间。",
    logLeftGameBot: "{name} 离开了游戏，由 {botName} 接管。",
    logDisconnected: "{name} 暂时断线。",
    logMatchStarted: "比赛开始，双方均从打2起步。",
    logHandDealt: "第 {handNumber} 局发牌完成，当前打 {level}。",
    logLeadsFirstTrick: "{name} 率先领出。",
    logTributeResisted: "抗贡成功：进贡方手握双大王，由 {name} 领出。",
    logPaidTribute: "{from} 向 {to} 进贡了 {card}。",
    logReturnedTribute: "{from} 向 {to} 还贡了 {card}。",
    logLeadsAfterTribute: "进还贡完成，{name} 领出。",
    logPlayed: "{name} 打出了 {combo}。",
    logFinished: "{name} 出完手牌，获得{place}。",
    logPassed: "{name} 过牌。",
    logAutoPassed: "{name} 无牌可出，已自动过牌。",
    logTakesLeadPartner: "{name} 接风领出。",
    logLeadsNextTrick: "{name} 赢得牌权，领出下一轮。",
    logTeamWonMatch: "{team} 赢得了整场比赛！",
    logTeamWonMatchOn: "{team} 在 {level} 过A成功，赢得整场比赛！",
    logStayedOnAce: "{team} 获得头游但队友末游，从 {from} 进入 {level}。",
    logAceFailedAttempt: "{team} 未过 {from}，进入 {level}。",
    logAceResetPartnerLast: "{team} 打 A3 队友末游，未过A重置回打 2。",
    logAceResetLost: "{team} 打 A3 未过，重置回打 2。",
    logTookAceLead: "{team} 赢下本局，下局坐庄打 {level}。",
    logTeamWonHand: "{team} 赢下本局，升 {gain} 级至打 {level}。",
    logHostEnded: "房主结束了游戏。",
    errors: {
      "Enter a table code.": "请输入房间码。",
      "No table with that code.": "未找到该房间码对应的牌桌。",
      "That table has ended.": "该房间已结束。",
      "That table is already playing.": "该房间已经开始对局。",
      "Red is full.": "红队人数已满。",
      "Blue is full.": "蓝队人数已满。",
      "No empty seat.": "房间已满。",
      "That seat is taken.": "该座位已被占用。",
      "You can only switch teams before a hand starts.": "只能在开局前切换队伍。",
      "Pick Red or Blue.": "请选择红队或蓝队。",
      "Only the host can start the match.": "只有房主可以开始对局。",
      "Only the host can deal the next hand.": "只有房主可以开始下一局。",
      "Only the host can end the game.": "只有房主可以结束游戏。",
      "Only the host can change bot difficulty.": "只有房主可以调整电脑难度。",
      "You can only change bot difficulty before a match starts.": "只能在开局前调整电脑难度。",
      "Choose Easy, Medium, or Hard.": "请选择简单、普通或困难。",
      "It is not your turn.": "现在不是你的回合。",
      "Select cards to play.": "请先选择要出的牌。",
      "Those cards are not a legal combination.": "所选牌不构成合法牌型。",
      "That play does not beat the current combination.": "所选牌大不过当前桌面的牌。",
      "You cannot pass when leading a trick.": "轮到你领出时不能过牌。",
      "Return a card of rank 10 or lower (not a level card or joker).": "请还一张10及以下的非级牌（不能是大小王）。",
      "Give your highest non-wild card as tribute.": "请进贡手中最大的非逢人配牌。",
      "You do not need to give a tribute card.": "你不需要进贡。",
      "No tribute payment is pending.": "当前无需进贡。",
      "You already have active tables open. End one before creating another.": "你已有进行中的房间，请先结束再创建新房间。",
      "Too many tables created recently. Please wait a moment.": "创建房间过于频繁，请稍后再试。",
      "The server is at table capacity. Please try again shortly.": "当前房间数已达上限，请稍后再试。",
    },
  },

  fr: {
    brand: "Guandan",
    pageTitle: "Guandan",
    languageLabel: "Langue",
    eyebrow: "Quatre joueurs · deux équipes",
    lede: "Jouez face à votre partenaire, videz vos 27 cartes et montez du 2 à l'As.",
    yourName: "Votre nom",
    namePlaceholder: "Joueur",
    chooseTeam: "Choisissez votre équipe",
    team1: "Rouge",
    team2: "Bleu",
    createTable: "Créer une table",
    codePlaceholder: "CODE",
    joinTable: "Rejoindre",
    rulesSummary: "Comment jouer une donne",
    rulesBody:
      "Jouez dans le sens antihoraire. Suivez avec la même combinaison plus forte ou jouez une bombe. Trois passes terminent le pli. Les cœurs du niveau actuel sont jokers. Les coéquipiers sont assis en face.",
    levelLabel: "Niveau",
    leaveGame: "Quitter",
    layoutLabel: "Mode",
    modeStandard: "Standard",
    modeMobile: "Mobile",
    menuBtn: "Menu",
    closeMenu: "Fermer",
    languageLabel: "Langue",
    gameLogTitle: "Journal",
    logEmpty: "Aucun coup pour l'instant.",
    endGame: "Terminer la partie",
    nowPrefix: "Tour",
    phaseLobby: "salon",
    phasePlaying: "en jeu",
    phaseTributePay: "tribut",
    phaseTributeReturn: "retour tribut",
    phaseHandOver: "donne terminée",
    phaseMatchOver: "match terminé",
    waitingLobbyCenter: "Choisissez votre équipe ci-dessous. Les places libres deviennent des bots au démarrage.",
    tributePayCenter: "Tribut : donnez votre plus forte carte (hors joker de niveau).",
    tributeCenter: "Tribut : rendez une carte de 10 ou moins.",
    leadCenter: "Jouez n'importe quelle combinaison valide.",
    handOverCenter: "Donne terminée",
    matchOverCenter: "Match terminé",
    emptySeat: "Place libre",
    botTag: "(bot)",
    partnerTag: "partenaire",
    awayTag: "absent",
    cardsCount: "{count} cartes",
    place1: "1er",
    place2: "2e",
    place3: "3e",
    place4: "4e",
    yourTeamBadge: "Votre équipe",
    teamFullBadge: "Complète",
    joinTeamBtn: "Rejoindre {team}",
    emptySlot: "Place libre",
    botDifficultyLabel: "Niveau IA",
    botDiffEasy: "Facile",
    botDiffMedium: "Moyen",
    botDiffHard: "Difficile",
    passChip: "Passe",
    lastPlayBadge: "Dernier coup",
    deselectBtn: "Tout désélectionner",
    passBtn: "Passer",
    playBtn: "Jouer",
    giveTributeBtn: "Donner le tribut",
    returnCardBtn: "Rendre la carte",
    startMatchBtn: "Lancer la partie",
    nextHandBtn: "Donne suivante",
    statusLobby: "Dans le salon. Choisissez Rouge ou Bleu avant que l'hôte lance la partie.",
    statusTributePay: "Sélectionnez votre carte de tribut à donner.",
    statusTributeWait: "En attente du tribut…",
    statusTributeReturn: "Sélectionnez une carte à rendre en tribut.",
    statusYourTurn: "À votre tour.",
    statusOtherTurn: "À {name} de jouer.",
    autoSkippingNotice: "Aucune carte jouable — passe automatique…",
    autoSkippedNotice: "Aucune carte jouable — votre tour a été passé automatiquement.",
    statusHandOver: "Donne terminée. {name} finit 1er. Les gagnants montent de {gain}.",
    statusHandOverTo: "Donne terminée. {name} finit 1er. {team} monte de {gain} vers {level}.",
    statusHandOverStayedAce: "Donne terminée. {team} finit 1er–4e et passe de {from} à {level}.",
    statusHandOverAceReset: "Donne terminée. {team} échoue à A3 et repart au niveau 2.",
    statusHandOverAceLead: "Donne terminée. {team} gagne la donne et joue {level} ensuite.",
    statusHandOverAndAceAdvanced:
      "Donne terminée. {team} monte de {gain} vers {level} ; {aceTeam} passe de {from} à {aceLevel}.",
    statusHandOverAndAceReset:
      "Donne terminée. {team} monte de {gain} vers {level} ; {aceTeam} échoue à A3 et repart au niveau 2.",
    statusHandOverAceLeadAndAceAdvanced:
      "Donne terminée. {team} joue {level} ensuite ; {aceTeam} passe de {from} à {aceLevel}.",
    statusHandOverAceLeadAndAceReset:
      "Donne terminée. {team} joue {level} ensuite ; {aceTeam} échoue à A3 et repart au niveau 2.",
    statusHandOverSimple: "Donne terminée.",
    statusMatchWon: "Votre équipe a remporté le match.",
    statusMatchLost: "L'autre équipe a remporté le match.",
    statusMatchWonOn: "Votre équipe a remporté le match en {level} !",
    statusMatchLostOn: "L'autre équipe a remporté le match en {level}.",
    tributeGivenTitle: "Tribut donné",
    tributeDoubleTitle: "Double tribut donné",
    tributeResistedTitle: "Tribut refusé",
    tributeResistedDetail: "{names} détient les deux jokers rouges",
    tributePendingPay: "En attente du tribut…",
    tributeReturnedLabel: "Rendu",
    connecting: "Connexion…",
    reconnecting: "Reconnexion…",
    connectionHiccup: "Coupure réseau — reconnexion…",
    cannotConnect: "Impossible de joindre le serveur.",
    cannotReach: "Serveur inaccessible. Veuillez réessayer.",
    leftGameNotice: "Vous avez quitté la partie.",
    hostEndedNotice: "L'hôte a mis fin à la partie.",
    tableClosedNotice: "La table n'est plus ouverte.",
    blackJoker: "Joker noir",
    redJoker: "Joker rouge",
    comboSingle: "Simple {rank}",
    comboPair: "Paire de {rank}",
    comboTriple: "Brelan de {rank}",
    comboFullHouse: "Full aux {rank}",
    comboStraight: "Suite au {rank}",
    comboTube: "3 paires suivies au {rank}",
    comboPlate: "2 brelans suivis au {rank}",
    comboBomb: "Bombe ({size}) de {rank}",
    comboStraightFlush: "Quinte flush au {rank}",
    comboJokerBomb: "Bombe des 4 Jokers",
    logJoinedTeam: "{name} a rejoint {team}.",
    logSwitchedTeam: "{name} a changé pour {team}.",
    logLeftTable: "{name} a quitté la table.",
    logLeftGameBot: "{name} a quitté la partie. {botName} prend le relais.",
    logDisconnected: "{name} s'est déconnecté.",
    logMatchStarted: "La partie commence. Les deux équipes démarrent au niveau 2.",
    logHandDealt: "Donne {handNumber} distribuée. Niveau actuel : {level}.",
    logLeadsFirstTrick: "{name} entame le premier pli.",
    logTributeResisted: "Tribut refusé : un joueur a les deux jokers rouges. {name} entame.",
    logPaidTribute: "{from} a payé le tribut {card} à {to}.",
    logReturnedTribute: "{from} a rendu {card} à {to}.",
    logLeadsAfterTribute: "{name} entame après le tribut.",
    logPlayed: "{name} a joué {combo}.",
    logFinished: "{name} a terminé {place}.",
    logPassed: "{name} a passé.",
    logAutoPassed: "{name} n'avait aucune carte jouable et a passé automatiquement.",
    logTakesLeadPartner: "{name} reprend la main pour son partenaire.",
    logLeadsNextTrick: "{name} entame le pli suivant.",
    logTeamWonMatch: "{team} remporte le match.",
    logTeamWonMatchOn: "{team} remporte le match en {level}.",
    logStayedOnAce: "{team} termine 1er–4e et passe de {from} à {level}.",
    logAceFailedAttempt: "{team} échoue en {from} et passe à {level}.",
    logAceResetPartnerLast: "{team} termine 1er–4e en A3 et repart au niveau 2.",
    logAceResetLost: "{team} échoue en A3 et repart au niveau 2.",
    logTookAceLead: "{team} gagne la donne et prend la main pour jouer {level} ensuite.",
    logTeamWonHand: "{team} gagne la donne et monte de {gain} vers {level}.",
    logHostEnded: "L'hôte a mis fin à la partie.",
    errors: {
      "Enter a table code.": "Entrez un code de table.",
      "No table with that code.": "Aucune table avec ce code.",
      "That table has ended.": "Cette table est terminée.",
      "That table is already playing.": "Cette table est déjà en cours de jeu.",
      "Red is full.": "L'équipe Rouge est complète.",
      "Blue is full.": "L'équipe Bleu est complète.",
      "No empty seat.": "Aucune place libre.",
      "That seat is taken.": "Cette place est déjà prise.",
      "You can only switch teams before a hand starts.": "Vous ne pouvez changer d'équipe qu'avant le début de la donne.",
      "Pick Red or Blue.": "Choisissez Rouge ou Bleu.",
      "Only the host can start the match.": "Seul l'hôte peut lancer la partie.",
      "Only the host can deal the next hand.": "Seul l'hôte peut distribuer la donne suivante.",
      "Only the host can end the game.": "Seul l'hôte peut mettre fin à la partie.",
      "Only the host can change bot difficulty.": "Seul l'hôte peut modifier le niveau de l'IA.",
      "You can only change bot difficulty before a match starts.": "Le niveau de l'IA ne peut être changé qu'avant le début de la partie.",
      "Choose Easy, Medium, or Hard.": "Choisissez Facile, Moyen ou Difficile.",
      "It is not your turn.": "Ce n'est pas votre tour.",
      "Select cards to play.": "Sélectionnez des cartes à jouer.",
      "Those cards are not a legal combination.": "Cette combinaison n'est pas valide.",
      "That play does not beat the current combination.": "Ce coup ne bat pas la combinaison actuelle.",
      "You cannot pass when leading a trick.": "Impossible de passer lorsque vous entamez un pli.",
      "Return a card of rank 10 or lower (not a level card or joker).": "Rendez une carte de valeur 10 ou moins (hors niveau et joker).",
      "Give your highest non-wild card as tribute.": "Donnez votre plus forte carte (hors joker de niveau) en tribut.",
      "You do not need to give a tribute card.": "Vous n'avez pas de tribut à donner.",
      "No tribute payment is pending.": "Aucun tribut n'est attendu.",
      "You already have active tables open. End one before creating another.": "Vous avez déjà des tables ouvertes. Terminez-en une d'abord.",
      "Too many tables created recently. Please wait a moment.": "Trop de tables créées récemment. Patientez un instant.",
      "The server is at table capacity. Please try again shortly.": "Capacité du serveur atteinte. Réessayez bientôt.",
    },
  },

  de: {
    brand: "Guandan",
    pageTitle: "Guandan",
    languageLabel: "Sprache",
    eyebrow: "Vier Spieler · zwei Teams",
    lede: "Sitze deinem Partner gegenüber, spiele alle 27 Karten aus und steige von 2 bis Ass auf.",
    yourName: "Dein Name",
    namePlaceholder: "Spieler",
    chooseTeam: "Team wählen",
    team1: "Rot",
    team2: "Blau",
    createTable: "Tisch erstellen",
    codePlaceholder: "CODE",
    joinTable: "Beitreten",
    rulesSummary: "So funktioniert eine Runde",
    rulesBody:
      "Gespielt wird gegen den Uhrzeigersinn. Folge mit der gleichen Kombination in höherem Wert oder wirf eine Bombe. Drei Pässe beenden den Stich. Herzen der aktuellen Stufe sind Joker. Teammitglieder sitzen sich gegenüber.",
    levelLabel: "Stufe",
    leaveGame: "Verlassen",
    layoutLabel: "Ansicht",
    modeStandard: "Standard",
    modeMobile: "Mobil",
    menuBtn: "Menü",
    closeMenu: "Schließen",
    languageLabel: "Sprache",
    gameLogTitle: "Spielverlauf",
    logEmpty: "Noch keine Züge.",
    endGame: "Spiel beenden",
    nowPrefix: "Jetzt",
    phaseLobby: "Lobby",
    phasePlaying: "im Spiel",
    phaseTributePay: "Tribut",
    phaseTributeReturn: "Tribut-Rückgabe",
    phaseHandOver: "Runde vorbei",
    phaseMatchOver: "Match vorbei",
    waitingLobbyCenter: "Wähle unten dein Team. Freie Plätze werden beim Start mit Bots besetzt.",
    tributePayCenter: "Tribut: Gib deine höchste Nicht-Joker-Karte ab.",
    tributeCenter: "Tribut: Gib eine Karte mit Wert 10 oder niedriger zurück.",
    leadCenter: "Spiele eine beliebige gültige Kombination an.",
    handOverCenter: "Runde beendet",
    matchOverCenter: "Match beendet",
    emptySeat: "Freier Platz",
    botTag: "(Bot)",
    partnerTag: "Partner",
    awayTag: "abwesend",
    cardsCount: "{count} Karten",
    place1: "1.",
    place2: "2.",
    place3: "3.",
    place4: "4.",
    yourTeamBadge: "Dein Team",
    teamFullBadge: "Voll",
    joinTeamBtn: "{team} beitreten",
    emptySlot: "Freier Platz",
    botDifficultyLabel: "Bot-Stärke",
    botDiffEasy: "Leicht",
    botDiffMedium: "Mittel",
    botDiffHard: "Schwer",
    passChip: "Passen",
    lastPlayBadge: "Letzter Zug",
    deselectBtn: "Alle abwählen",
    passBtn: "Passen",
    playBtn: "Ausspielen",
    giveTributeBtn: "Tribut zahlen",
    returnCardBtn: "Karte zurückgeben",
    startMatchBtn: "Match starten",
    nextHandBtn: "Nächste Runde",
    statusLobby: "In der Lobby. Spieler können vor dem Start Rot oder Blau wählen.",
    statusTributePay: "Wähle deine Tribut-Karte zum Abgeben.",
    statusTributeWait: "Warte auf Tribut…",
    statusTributeReturn: "Wähle eine Karte für die Tribut-Rückgabe.",
    statusYourTurn: "Du bist am Zug.",
    statusOtherTurn: "{name} ist am Zug.",
    autoSkippingNotice: "Keine spielbaren Karten — Zug wird automatisch gepasst…",
    autoSkippedNotice: "Keine spielbaren Karten — dein Zug wurde automatisch gepasst.",
    statusHandOver: "Runde vorbei. {name} wurde Erster. Gewinner steigen um {gain}.",
    statusHandOverTo: "Runde vorbei. {name} wurde Erster. {team} steigt um {gain} auf {level}.",
    statusHandOverStayedAce: "Runde vorbei. {team} wurde 1. und 4. und rückt von {from} auf {level}.",
    statusHandOverAceReset: "Runde vorbei. {team} scheitert auf A3 und fällt zurück auf Stufe 2.",
    statusHandOverAceLead: "Runde vorbei. {team} gewinnt die Runde und spielt als Nächstes {level}.",
    statusHandOverAndAceAdvanced:
      "Runde vorbei. {team} steigt um {gain} auf {level}; {aceTeam} rückt von {from} auf {aceLevel}.",
    statusHandOverAndAceReset:
      "Runde vorbei. {team} steigt um {gain} auf {level}; {aceTeam} scheitert auf A3 und fällt zurück auf Stufe 2.",
    statusHandOverAceLeadAndAceAdvanced:
      "Runde vorbei. {team} spielt als Nächstes {level}; {aceTeam} rückt von {from} auf {aceLevel}.",
    statusHandOverAceLeadAndAceReset:
      "Runde vorbei. {team} spielt als Nächstes {level}; {aceTeam} scheitert auf A3 und fällt zurück auf Stufe 2.",
    statusHandOverSimple: "Runde vorbei.",
    statusMatchWon: "Dein Team hat das Match gewonnen.",
    statusMatchLost: "Das andere Team hat das Match gewonnen.",
    statusMatchWonOn: "Dein Team hat das Match auf {level} gewonnen!",
    statusMatchLostOn: "Das andere Team hat das Match auf {level} gewonnen.",
    tributeGivenTitle: "Gegebener Tribut",
    tributeDoubleTitle: "Doppelter Tribut",
    tributeResistedTitle: "Tribut abgewehrt",
    tributeResistedDetail: "{names} hat beide roten Joker",
    tributePendingPay: "Tribut ausstehend…",
    tributeReturnedLabel: "Zurück",
    connecting: "Verbinde…",
    reconnecting: "Verbinde neu…",
    connectionHiccup: "Verbindungsstörung — verbinde neu…",
    cannotConnect: "Verbindung zum Spielserver fehlgeschlagen.",
    cannotReach: "Server nicht erreichbar. Bitte erneut versuchen.",
    leftGameNotice: "Du hast das Spiel verlassen.",
    hostEndedNotice: "Der Host hat das Spiel beendet.",
    tableClosedNotice: "Der Tisch ist nicht mehr geöffnet.",
    blackJoker: "Schwarzer Joker",
    redJoker: "Roter Joker",
    comboSingle: "Einzelkarte {rank}",
    comboPair: "Paar {rank}",
    comboTriple: "Drilling {rank}",
    comboFullHouse: "Full House {rank}",
    comboStraight: "Straße bis {rank}",
    comboTube: "3 Paare in Folge bis {rank}",
    comboPlate: "2 Drillinge in Folge bis {rank}",
    comboBomb: "{size}er-Bombe {rank}",
    comboStraightFlush: "Straight Flush bis {rank}",
    comboJokerBomb: "Joker-Bombe",
    logJoinedTeam: "{name} ist {team} beigetreten.",
    logSwitchedTeam: "{name} hat zu {team} gewechselt.",
    logLeftTable: "{name} hat den Tisch verlassen.",
    logLeftGameBot: "{name} hat das Spiel verlassen. {botName} übernimmt.",
    logDisconnected: "{name} hat die Verbindung verloren.",
    logMatchStarted: "Match gestartet. Beide Teams beginnen auf Stufe 2.",
    logHandDealt: "Runde {handNumber} ausgeteilt. Aktuelle Stufe: {level}.",
    logLeadsFirstTrick: "{name} eröffnet den ersten Stich.",
    logTributeResisted: "Tribut abgewehrt: beide roten Joker auf der Hand. {name} eröffnet.",
    logPaidTribute: "{from} zahlte Tribut {card} an {to}.",
    logReturnedTribute: "{from} gab {card} an {to} zurück.",
    logLeadsAfterTribute: "{name} eröffnet nach dem Tribut.",
    logPlayed: "{name} spielte {combo}.",
    logFinished: "{name} beendete als {place}",
    logPassed: "{name} passte.",
    logAutoPassed: "{name} hatte keine spielbaren Karten und passte automatisch.",
    logTakesLeadPartner: "{name} übernimmt das Anspiel für den Partner.",
    logLeadsNextTrick: "{name} eröffnet den nächsten Stich.",
    logTeamWonMatch: "{team} gewinnt das Match.",
    logTeamWonMatchOn: "{team} gewinnt das Match auf {level}.",
    logStayedOnAce: "{team} wurde 1. und 4. und rückt von {from} auf {level}.",
    logAceFailedAttempt: "{team} scheitert auf {from} und rückt auf {level}.",
    logAceResetPartnerLast: "{team} wurde 1. und 4. auf A3 und fällt zurück auf Stufe 2.",
    logAceResetLost: "{team} scheitert auf A3 und fällt zurück auf Stufe 2.",
    logTookAceLead: "{team} gewinnt die Runde und spielt als Nächstes {level}.",
    logTeamWonHand: "{team} gewinnt die Runde und steigt um {gain} auf {level}.",
    logHostEnded: "Der Host hat das Spiel beendet.",
    errors: {
      "Enter a table code.": "Gib einen Tischcode ein.",
      "No table with that code.": "Kein Tisch mit diesem Code gefunden.",
      "That table has ended.": "Dieser Tisch wurde beendet.",
      "That table is already playing.": "An diesem Tisch wird bereits gespielt.",
      "Red is full.": "Team Rot ist voll.",
      "Blue is full.": "Team Blau ist voll.",
      "No empty seat.": "Kein freier Platz.",
      "That seat is taken.": "Dieser Platz ist bereits belegt.",
      "You can only switch teams before a hand starts.": "Teamwechsel ist nur vor Rundenbeginn möglich.",
      "Pick Red or Blue.": "Wähle Rot oder Blau.",
      "Only the host can start the match.": "Nur der Host kann das Match starten.",
      "Only the host can deal the next hand.": "Nur der Host kann die nächste Runde austeilen.",
      "Only the host can end the game.": "Nur der Host kann das Spiel beenden.",
      "Only the host can change bot difficulty.": "Nur der Host kann die Bot-Stärke ändern.",
      "You can only change bot difficulty before a match starts.": "Die Bot-Stärke kann nur vor Matchbeginn geändert werden.",
      "Choose Easy, Medium, or Hard.": "Wähle Leicht, Mittel oder Schwer.",
      "It is not your turn.": "Du bist nicht am Zug.",
      "Select cards to play.": "Wähle Karten zum Ausspielen aus.",
      "Those cards are not a legal combination.": "Das ist keine gültige Kombination.",
      "That play does not beat the current combination.": "Dieser Zug schlägt die aktuelle Kombination nicht.",
      "You cannot pass when leading a trick.": "Beim Anspielen kannst du nicht passen.",
      "Return a card of rank 10 or lower (not a level card or joker).": "Gib eine Karte mit Wert 10 oder niedriger zurück (keine Stufenkarte oder Joker).",
      "Give your highest non-wild card as tribute.": "Gib deine höchste Nicht-Wildcard als Tribut ab.",
      "You do not need to give a tribute card.": "Du musst keine Tribut-Karte abgeben.",
      "No tribute payment is pending.": "Derzeit ist kein Tribut fällig.",
      "You already have active tables open. End one before creating another.": "Du hast bereits aktive Tische offen. Beende zuerst einen.",
      "Too many tables created recently. Please wait a moment.": "Zu viele Tische in kurzer Zeit erstellt. Bitte warte kurz.",
      "The server is at table capacity. Please try again shortly.": "Der Server ist voll ausgelastet. Bitte später erneut versuchen.",
    },
  },

  es: {
    brand: "Guandan",
    pageTitle: "Guandan",
    languageLabel: "Idioma",
    eyebrow: "Cuatro jugadores · dos equipos",
    lede: "Siéntate frente a tu compañero, descarta las 27 cartas y sube del 2 al As.",
    yourName: "Tu nombre",
    namePlaceholder: "Jugador",
    chooseTeam: "Elige tu equipo",
    team1: "Rojo",
    team2: "Azul",
    createTable: "Crear mesa",
    codePlaceholder: "CÓDIGO",
    joinTable: "Unirse",
    rulesSummary: "Cómo se juega una mano",
    rulesBody:
      "Se juega en sentido antihorario. Responde con la misma combinación de mayor rango o lanza una bomba. Tres pasos terminan la baza. Los corazones del nivel actual son comodines. Los compañeros se sientan enfrente.",
    levelLabel: "Nivel",
    leaveGame: "Salir",
    layoutLabel: "Vista",
    modeStandard: "Estándar",
    modeMobile: "Móvil",
    menuBtn: "Menú",
    closeMenu: "Cerrar",
    languageLabel: "Idioma",
    gameLogTitle: "Registro",
    logEmpty: "Aún no hay jugadas.",
    endGame: "Terminar partida",
    nowPrefix: "Turno",
    phaseLobby: "sala",
    phasePlaying: "jugando",
    phaseTributePay: "tributo",
    phaseTributeReturn: "devolución",
    phaseHandOver: "mano terminada",
    phaseMatchOver: "partida terminada",
    waitingLobbyCenter: "Elige tu equipo abajo. Los asientos vacíos serán bots cuando el anfitrión empiece.",
    tributePayCenter: "Tributo: entrega tu carta más alta (sin comodín de nivel).",
    tributeCenter: "Tributo: devuelve una carta de 10 o menor.",
    leadCenter: "Abre con cualquier combinación legal.",
    handOverCenter: "Mano terminada",
    matchOverCenter: "Partida terminada",
    emptySeat: "Asiento libre",
    botTag: "(bot)",
    partnerTag: "compañero",
    awayTag: "ausente",
    cardsCount: "{count} cartas",
    place1: "1.º",
    place2: "2.º",
    place3: "3.º",
    place4: "4.º",
    yourTeamBadge: "Tu equipo",
    teamFullBadge: "Lleno",
    joinTeamBtn: "Unirse a {team}",
    emptySlot: "Asiento libre",
    botDifficultyLabel: "Nivel de bots",
    botDiffEasy: "Fácil",
    botDiffMedium: "Medio",
    botDiffHard: "Difícil",
    passChip: "Paso",
    lastPlayBadge: "Última jugada",
    deselectBtn: "Deseleccionar todo",
    passBtn: "Pasar",
    playBtn: "Jugar",
    giveTributeBtn: "Dar tributo",
    returnCardBtn: "Devolver carta",
    startMatchBtn: "Iniciar partida",
    nextHandBtn: "Siguiente mano",
    statusLobby: "En la sala. Los jugadores pueden elegir Rojo o Azul antes de empezar.",
    statusTributePay: "Selecciona tu carta de tributo para entregar.",
    statusTributeWait: "Esperando tributo…",
    statusTributeReturn: "Selecciona una carta para devolver por tributo.",
    statusYourTurn: "Tu turno.",
    statusOtherTurn: "Turno de {name}.",
    autoSkippingNotice: "Sin cartas jugables — pasando turno automáticamente…",
    autoSkippedNotice: "Sin cartas jugables — tu turno se pasó automáticamente.",
    statusHandOver: "Mano terminada. {name} acabó 1.º. Los ganadores suben {gain}.",
    statusHandOverTo: "Mano terminada. {name} acabó 1.º. {team} sube {gain} hasta {level}.",
    statusHandOverStayedAce: "Mano terminada. {team} acabó 1.º–4.º y pasa de {from} a {level}.",
    statusHandOverAceReset: "Mano terminada. {team} falló en A3 y vuelve al nivel 2.",
    statusHandOverAceLead: "Mano terminada. {team} ganó la mano y jugará {level} después.",
    statusHandOverAndAceAdvanced:
      "Mano terminada. {team} sube {gain} hasta {level}; {aceTeam} pasa de {from} a {aceLevel}.",
    statusHandOverAndAceReset:
      "Mano terminada. {team} sube {gain} hasta {level}; {aceTeam} falló en A3 y vuelve al nivel 2.",
    statusHandOverAceLeadAndAceAdvanced:
      "Mano terminada. {team} jugará {level} después; {aceTeam} pasa de {from} a {aceLevel}.",
    statusHandOverAceLeadAndAceReset:
      "Mano terminada. {team} jugará {level} después; {aceTeam} falló en A3 y vuelve al nivel 2.",
    statusHandOverSimple: "Mano terminada.",
    statusMatchWon: "Tu equipo ganó la partida.",
    statusMatchLost: "El otro equipo ganó la partida.",
    statusMatchWonOn: "¡Tu equipo ganó la partida en {level}!",
    statusMatchLostOn: "El otro equipo ganó la partida en {level}.",
    tributeGivenTitle: "Tributo entregado",
    tributeDoubleTitle: "Doble tributo entregado",
    tributeResistedTitle: "Tributo resistido",
    tributeResistedDetail: "{names} tiene ambos comodines rojos",
    tributePendingPay: "Esperando tributo…",
    tributeReturnedLabel: "Devuelta",
    connecting: "Conectando…",
    reconnecting: "Reconectando…",
    connectionHiccup: "Corte de red — reconectando…",
    cannotConnect: "No se pudo conectar al servidor.",
    cannotReach: "No se pudo contactar con el servidor. Inténtalo de nuevo.",
    leftGameNotice: "Has salido de la partida.",
    hostEndedNotice: "El anfitrión terminó la partida.",
    tableClosedNotice: "La mesa ya no está abierta.",
    blackJoker: "Comodín negro",
    redJoker: "Comodín rojo",
    comboSingle: "Carta sola {rank}",
    comboPair: "Pareja de {rank}",
    comboTriple: "Trío de {rank}",
    comboFullHouse: "Full de {rank}",
    comboStraight: "Escalera al {rank}",
    comboTube: "3 parejas seguidas al {rank}",
    comboPlate: "2 tríos seguidos al {rank}",
    comboBomb: "Bomba ({size}) de {rank}",
    comboStraightFlush: "Escalera de color al {rank}",
    comboJokerBomb: "Bomba de comodines",
    logJoinedTeam: "{name} se unió a {team}.",
    logSwitchedTeam: "{name} se cambió a {team}.",
    logLeftTable: "{name} salió de la mesa.",
    logLeftGameBot: "{name} salió de la partida. {botName} toma el relevo.",
    logDisconnected: "{name} se desconectó.",
    logMatchStarted: "Partida iniciada. Ambos equipos comienzan en nivel 2.",
    logHandDealt: "Mano {handNumber} repartida. Nivel actual: {level}.",
    logLeadsFirstTrick: "{name} abre la primera baza.",
    logTributeResisted: "Tributo resistido: alguien tenía los dos comodines rojos. Abre {name}.",
    logPaidTribute: "{from} pagó tributo {card} a {to}.",
    logReturnedTribute: "{from} devolvió {card} a {to}.",
    logLeadsAfterTribute: "{name} abre tras el tributo.",
    logPlayed: "{name} jugó {combo}.",
    logFinished: "{name} terminó {place}.",
    logPassed: "{name} pasó.",
    logAutoPassed: "{name} no tenía cartas jugables y pasó automáticamente.",
    logTakesLeadPartner: "{name} toma la salida por su compañero.",
    logLeadsNextTrick: "{name} abre la siguiente baza.",
    logTeamWonMatch: "{team} gana la partida.",
    logTeamWonMatchOn: "{team} gana la partida en {level}.",
    logStayedOnAce: "{team} acabó 1.º–4.º y pasa de {from} a {level}.",
    logAceFailedAttempt: "{team} falló {from} y pasa a {level}.",
    logAceResetPartnerLast: "{team} acabó 1.º–4.º en A3 y vuelve al nivel 2.",
    logAceResetLost: "{team} falló A3 y vuelve al nivel 2.",
    logTookAceLead: "{team} gana la mano y toma el turno para jugar {level}.",
    logTeamWonHand: "{team} gana la mano y sube {gain} hasta {level}.",
    logHostEnded: "El anfitrión terminó la partida.",
    errors: {
      "Enter a table code.": "Introduce un código de mesa.",
      "No table with that code.": "No hay ninguna mesa con ese código.",
      "That table has ended.": "Esa mesa ya ha terminado.",
      "That table is already playing.": "Esa mesa ya está jugando.",
      "Red is full.": "El equipo Rojo está lleno.",
      "Blue is full.": "El equipo Azul está lleno.",
      "No empty seat.": "No hay asientos libres.",
      "That seat is taken.": "Ese asiento ya está ocupado.",
      "You can only switch teams before a hand starts.": "Solo puedes cambiar de equipo antes de empezar la mano.",
      "Pick Red or Blue.": "Elige Rojo o Azul.",
      "Only the host can start the match.": "Solo el anfitrión puede iniciar la partida.",
      "Only the host can deal the next hand.": "Solo el anfitrión puede repartir la siguiente mano.",
      "Only the host can end the game.": "Solo el anfitrión puede terminar la partida.",
      "Only the host can change bot difficulty.": "Solo el anfitrión puede cambiar el nivel de los bots.",
      "You can only change bot difficulty before a match starts.": "Solo puedes cambiar el nivel de los bots antes de empezar la partida.",
      "Choose Easy, Medium, or Hard.": "Elige Fácil, Medio o Difícil.",
      "It is not your turn.": "No es tu turno.",
      "Select cards to play.": "Selecciona cartas para jugar.",
      "Those cards are not a legal combination.": "Esas cartas no forman una combinación válida.",
      "That play does not beat the current combination.": "Esa jugada no supera la combinación actual.",
      "You cannot pass when leading a trick.": "No puedes pasar al abrir una baza.",
      "Return a card of rank 10 or lower (not a level card or joker).": "Devuelve una carta de valor 10 o inferior (sin carta de nivel ni comodín).",
      "Give your highest non-wild card as tribute.": "Entrega tu carta más alta (sin comodín de nivel) como tributo.",
      "You do not need to give a tribute card.": "No tienes que entregar tributo.",
      "No tribute payment is pending.": "No hay tributo pendiente.",
      "You already have active tables open. End one before creating another.": "Ya tienes mesas activas abiertas. Termina una primero.",
      "Too many tables created recently. Please wait a moment.": "Demasiadas mesas creadas recientemente. Espera un momento.",
      "The server is at table capacity. Please try again shortly.": "El servidor está lleno. Inténtalo de nuevo en breve.",
    },
  },
};

function normalizeLang(input) {
  const raw = String(input || "").trim().toLowerCase();
  if (raw === "en" || raw.startsWith("en-")) return "en";
  if (raw === "fr" || raw.startsWith("fr-")) return "fr";
  if (raw === "de" || raw.startsWith("de-")) return "de";
  if (raw === "es" || raw.startsWith("es-")) return "es";
  if (raw === "zh" || raw.startsWith("zh-")) return "zh-CN";
  return "zh-CN";
}

function detectInitialLang() {
  try {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("lang");
      if (param) return normalizeLang(param);
    }
  } catch {}
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("guandan-lang");
      if (saved && DICT[saved]) return saved;
    }
  } catch {}
  return "zh-CN";
}

let currentLang = detectInitialLang();

function getLang() {
  return currentLang;
}

function setLang(lang) {
  const next = normalizeLang(lang);
  currentLang = DICT[next] ? next : "zh-CN";
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem("guandan-lang", currentLang);
  } catch {}
  if (typeof document !== "undefined") {
    document.documentElement.lang = currentLang;
    document.title = t("pageTitle");
  }
  return currentLang;
}

function t(key, vars = {}) {
  const table = DICT[currentLang] || DICT.en;
  let template = table[key] ?? DICT.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    template = template.replaceAll(`{${k}}`, String(v));
  }
  return template;
}

function tTeam(team) {
  return team === 1 ? t("team2") : t("team1");
}

function tError(message) {
  if (!message) return "";
  const table = DICT[currentLang] || DICT.en;
  return (table.errors && table.errors[message]) || message;
}

function tCombo(combo, handLevel) {
  if (!combo) return "";
  const level = combo.level ?? handLevel ?? 2;
  const rankName = (r) => {
    if (r === 1) return "A";
    if (r === 20) return RANK_LABELS[level] || String(level);
    if (r === 99) return t("blackJoker");
    if (r === 100) return t("redJoker");
    return RANK_LABELS[r] || String(r);
  };
  const rank = rankName(combo.strength);
  switch (combo.type) {
    case "single":
      return t("comboSingle", { rank });
    case "pair":
      return t("comboPair", { rank });
    case "triple":
      return t("comboTriple", { rank });
    case "fullHouse":
      return t("comboFullHouse", { rank });
    case "straight":
      return t("comboStraight", { rank });
    case "tube":
      return t("comboTube", { rank });
    case "plate":
      return t("comboPlate", { rank });
    case "bomb":
      return t("comboBomb", { size: combo.size || 4, rank });
    case "straightFlush":
      return t("comboStraightFlush", { rank });
    case "jokerBomb":
      return t("comboJokerBomb");
    default:
      return combo.label || combo.type || "";
  }
}

function tLog(entry, handLevel) {
  if (!entry) return "";
  if (!entry.key) return entry.text || "";
  const p = entry.params || {};
  switch (entry.key) {
    case "joinedTeam":
      return t("logJoinedTeam", { name: p.name, team: tTeam(p.team) });
    case "switchedTeam":
      return t("logSwitchedTeam", { name: p.name, team: tTeam(p.team) });
    case "leftTable":
      return t("logLeftTable", { name: p.name });
    case "leftGameBot":
      return t("logLeftGameBot", { name: p.name, botName: p.botName });
    case "disconnected":
      return t("logDisconnected", { name: p.name });
    case "matchStarted":
      return t("logMatchStarted");
    case "handDealt":
      return t("logHandDealt", { handNumber: p.handNumber, level: p.level });
    case "leadsFirstTrick":
      return t("logLeadsFirstTrick", { name: p.name });
    case "tributeResisted":
      return t("logTributeResisted", { name: p.name });
    case "paidTribute":
      return t("logPaidTribute", { from: p.from, card: p.card, to: p.to });
    case "returnedTribute":
      return t("logReturnedTribute", {
        from: p.from,
        card: p.card || t("tributeReturnedLabel"),
        to: p.to,
      });
    case "leadsAfterTribute":
      return t("logLeadsAfterTribute", { name: p.name });
    case "played":
      return t("logPlayed", { name: p.name, combo: tCombo(p.combo, handLevel) });
    case "finished":
      return t("logFinished", { name: p.name, place: t(`place${p.place}`) });
    case "passed":
      return t("logPassed", { name: p.name });
    case "autoPassed":
      return t("logAutoPassed", { name: p.name });
    case "takesLeadPartner":
      return t("logTakesLeadPartner", { name: p.name });
    case "leadsNextTrick":
      return t("logLeadsNextTrick", { name: p.name });
    case "teamWonMatch":
      return p.level
        ? t("logTeamWonMatchOn", { team: tTeam(p.team), level: p.level })
        : t("logTeamWonMatch", { team: tTeam(p.team) });
    case "stayedOnAce":
      return t("logStayedOnAce", {
        team: tTeam(p.team),
        from: p.from || "A1",
        level: p.level || "A2",
      });
    case "aceFailedAttempt":
      return t("logAceFailedAttempt", {
        team: tTeam(p.team),
        from: p.from || "A1",
        level: p.level || "A2",
      });
    case "aceResetPartnerLast":
      return t("logAceResetPartnerLast", { team: tTeam(p.team) });
    case "aceResetLost":
      return t("logAceResetLost", { team: tTeam(p.team) });
    case "tookAceLead":
      return t("logTookAceLead", { team: tTeam(p.team), level: p.level || "A1" });
    case "teamWonHand":
      return t("logTeamWonHand", { team: tTeam(p.team), gain: p.gain, level: p.level });
    case "hostEnded":
      return t("logHostEnded");
    default:
      return entry.text || "";
  }
}

if (typeof document !== "undefined") {
  document.documentElement.lang = currentLang;
  document.title = t("pageTitle");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    LANGUAGES,
    DICT,
    normalizeLang,
    detectInitialLang,
    getLang,
    setLang,
    t,
    tTeam,
    tError,
    tCombo,
    tLog,
  };
}
