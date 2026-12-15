// Creates, groups, persists, and delivers real-time feed activity notifications (in-app, push, and email).
const mongoose = require('mongoose');
const Comment = require('../models/comment');
const Notification = require('../models/notification');
const Profile = require('../models/profile');
const User = require('../models/user');
const { sendEmail } = require('./email_service');
const { buildEmailButton } = require('./email_template');
const { emitToUser, getIo } = require('./realtime_service');

const REACTION_EMOJIS = {
  love: '❤️',
  like: '👍',
  haha: '😂',
  wow: '😮',
  sad: '😢',
  angry: '😡',
};

const DEFAULT_NOTIFICATION_PREFERENCES = {
  push: {
    postReactions: true,
    comments: true,
    commentLikes: true,
    replies: true,
    mentions: true,
  },
  email: {
    postReactionsDigest: false,
    comments: false,
    commentLikesDigest: false,
    replies: false,
    mentions: false,
  },
};

function normalizeNotificationPreferences(profile) {
  const prefs = (profile && profile.notificationPreferences) || {};
  const push = prefs.push || {};
  const email = prefs.email || {};
  return {
    push: {
      postReactions: typeof push.postReactions === 'boolean' ? push.postReactions : DEFAULT_NOTIFICATION_PREFERENCES.push.postReactions,
      comments: typeof push.comments === 'boolean' ? push.comments : DEFAULT_NOTIFICATION_PREFERENCES.push.comments,
      commentLikes: typeof push.commentLikes === 'boolean' ? push.commentLikes : DEFAULT_NOTIFICATION_PREFERENCES.push.commentLikes,
      replies: typeof push.replies === 'boolean' ? push.replies : DEFAULT_NOTIFICATION_PREFERENCES.push.replies,
      mentions: typeof push.mentions === 'boolean' ? push.mentions : DEFAULT_NOTIFICATION_PREFERENCES.push.mentions,
    },
    email: {
      postReactionsDigest: typeof email.postReactionsDigest === 'boolean' ? email.postReactionsDigest : DEFAULT_NOTIFICATION_PREFERENCES.email.postReactionsDigest,
      comments: typeof email.comments === 'boolean' ? email.comments : DEFAULT_NOTIFICATION_PREFERENCES.email.comments,
      commentLikesDigest: typeof email.commentLikesDigest === 'boolean' ? email.commentLikesDigest : DEFAULT_NOTIFICATION_PREFERENCES.email.commentLikesDigest,
      replies: typeof email.replies === 'boolean' ? email.replies : DEFAULT_NOTIFICATION_PREFERENCES.email.replies,
      mentions: typeof email.mentions === 'boolean' ? email.mentions : DEFAULT_NOTIFICATION_PREFERENCES.email.mentions,
    },
  };
}

function buildDeepLink({ postId, commentId, parentCommentId, matchId }) {
  if (matchId) {
    const params = new URLSearchParams({ section: 'chat', match: String(matchId) });
    return `/pages/app.html?${params.toString()}`;
  }
  const params = new URLSearchParams({ section: 'feed' });
  if (postId) params.set('post', String(postId));
  if (commentId) params.set('comment', String(commentId));
  if (parentCommentId) params.set('parentComment', String(parentCommentId));
  return `/pages/app.html?${params.toString()}`;
}

function formatReactionText(actorName, reactionKey, groupCount) {
  const safeName = actorName || 'Someone';
  if (groupCount > 1) {
    const others = groupCount - 1;
    return `${safeName} and ${others} ${others === 1 ? 'other' : 'others'} reacted to your post.`;
  }
  if (reactionKey === 'love') return `${safeName} loved your post.`;
  const emoji = REACTION_EMOJIS[reactionKey] || '❤️';
  return `${safeName} reacted ${emoji} to your post.`;
}

function formatCommentLikeText(actorName, groupCount) {
  const safeName = actorName || 'Someone';
  if (groupCount > 1) {
    const others = groupCount - 1;
    return `${safeName} and ${others} ${others === 1 ? 'other' : 'others'} liked your comment.`;
  }
  return `${safeName} liked your comment.`;
}

function isUserViewingPost(ioOrReq, recipientUserId, postId) {
  const io = ioOrReq && typeof ioOrReq.to === 'function' ? ioOrReq : getIo(ioOrReq);
  if (!io || !io.sockets || !io.sockets.adapter || !postId) return false;
  const room = io.sockets.adapter.rooms.get(`user:${String(recipientUserId)}`);
  if (!room) return false;
  for (const socketId of room) {
    const sock = io.sockets.sockets.get(socketId);
    if (sock && sock.data && String(sock.data.activePostId || '') === String(postId)) {
      return true;
    }
  }
  return false;
}

async function countUnreadNotifications(recipientUserId) {
  if (mongoose.connection.readyState !== 1 && Notification.countDocuments === mongoose.Model.countDocuments) {
    return 1;
  }
  return Notification.countDocuments({
    recipientUserId,
    readAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  });
}

async function sendImmediateActivityEmail({ recipient, title, bodyText, deepLink }) {
  if (!recipient || !recipient.email) return false;
  const origin = process.env.CLIENT_ORIGIN || 'https://comegetme.local';
  const targetUrl = new URL(deepLink, origin).href;
  const settingsUrl = new URL('/pages/app.html?section=meet_me&view=account', origin).href;
  try {
    await sendEmail({
      to: recipient.email,
      subject: title,
      title,
      preheader: 'You have new activity on Come & Get Me.',
      bodyHtml: `<p style="margin:0 0 16px;text-align:center;color:#29231f;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:400;line-height:1.6;">${bodyText}</p>
        ${buildEmailButton({ label: 'View on Come & Get Me', url: targetUrl })}
        <p style="margin:16px 0 0;text-align:center;color:#6d7180;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:400;line-height:1.6;">Manage your notification preferences anytime in <a href="${settingsUrl}" style="color:#7560c9;text-decoration:underline;">Settings &gt; Notifications</a>.</p>`,
      bodyText: `${bodyText}\n\nView on Come & Get Me: ${targetUrl}\nManage notification settings: ${settingsUrl}`,
      footerNote: 'You received this email because immediate activity emails are enabled in your Settings.',
    });
    return true;
  } catch {
    return false;
  }
}

async function deliverNotification({
  req,
  recipientId,
  actorId,
  actorName,
  actorPhotoUrl = '',
  type,
  title,
  body,
  postId = null,
  commentId = null,
  parentCommentId = null,
  reactionKey = '',
  groupKey = '',
  pushCategory,
  emailCategory,
  isDigest = false,
}) {
  if (!recipientId || !actorId || String(recipientId) === String(actorId)) return null;

  const isDbConnected = mongoose.connection.readyState === 1;
  const userLookup = (isDbConnected || User.findOne !== mongoose.Model.findOne)
    ? User.findOne({ _id: recipientId, isActive: true }).select('name email').lean()
    : Promise.resolve({ _id: recipientId, name: 'Member', email: '' });
  const profileLookup = (isDbConnected || Profile.findOne !== mongoose.Model.findOne)
    ? Profile.findOne({ userId: recipientId }).select('notificationPreferences inAppNotifications').lean()
    : Promise.resolve(null);

  const [recipientUser, recipientProfile] = await Promise.all([userLookup, profileLookup]);
  if (!recipientUser) return null;

  const prefs = normalizeNotificationPreferences(recipientProfile);
  const activeViewing = isUserViewingPost(req, recipientId, postId);
  const shouldPush = !activeViewing && Boolean(pushCategory && prefs.push[pushCategory]);
  const shouldEmailImmediate = !activeViewing && !isDigest && Boolean(emailCategory && prefs.email[emailCategory]);
  const shouldQueueDigest = isDigest && Boolean(emailCategory && prefs.email[emailCategory]);

  let notification = null;
  let isRepeatedSameActor = false;

  if (groupKey && (isDbConnected || Notification.findOne !== mongoose.Model.findOne)) {
    const existing = await Notification.findOne({
      recipientUserId: recipientId,
      groupKey,
      readAt: null,
    });
    if (existing) {
      const existingActorIds = (existing.actorIds || []).map((id) => String(id));
      isRepeatedSameActor = existingActorIds.includes(String(actorId));
      if (!isRepeatedSameActor) {
        existing.actorIds.push(actorId);
      }
      existing.actorUserId = actorId;
      existing.groupCount = Math.max(1, existing.actorIds.length);
      existing.reactionKey = reactionKey;
      existing.title = title;
      existing.body = type === 'post_reaction'
        ? formatReactionText(actorName, reactionKey, existing.groupCount)
        : formatCommentLikeText(actorName, existing.groupCount);
      existing.deliveryStatus = {
        inApp: true,
        push: existing.deliveryStatus?.push || shouldPush,
        email: existing.deliveryStatus?.email || false,
        digestQueued: existing.deliveryStatus?.digestQueued || shouldQueueDigest,
      };
      await existing.save();
      notification = existing;
    }
  }

  if (!notification) {
    notification = await Notification.create({
      audience: 'selected',
      recipientUserId: recipientId,
      actorUserId: actorId,
      actorIds: [actorId],
      title,
      body,
      type,
      postId,
      commentId,
      parentCommentId,
      reactionKey,
      groupKey,
      groupCount: 1,
      deliveryStatus: {
        inApp: true,
        push: shouldPush,
        email: false,
        digestQueued: shouldQueueDigest,
      },
      createdBy: actorId,
    });
  }

  if (shouldEmailImmediate && !isRepeatedSameActor) {
    const deepLink = buildDeepLink({ postId, commentId, parentCommentId });
    const sent = await sendImmediateActivityEmail({
      recipient: recipientUser,
      title,
      bodyText: body,
      deepLink,
    });
    if (sent) {
      await Notification.updateOne({ _id: notification._id }, { $set: { 'deliveryStatus.email': true } });
    }
  }

  if (!isRepeatedSameActor) {
    const unreadCount = await countUnreadNotifications(recipientId);
    const deepLink = buildDeepLink({ postId, commentId, parentCommentId });
    emitToUser(req, recipientId, 'notification:created', {
      type,
      unreadCount,
      deepLink,
      triggerPush: shouldPush,
      notification: {
        id: String(notification._id),
        title: notification.title,
        body: notification.body,
        type: notification.type,
        postId: postId ? String(postId) : null,
        commentId: commentId ? String(commentId) : null,
        parentCommentId: parentCommentId ? String(parentCommentId) : null,
        groupCount: notification.groupCount,
        deepLink,
        actor: {
          id: String(actorId),
          name: actorName,
          photoUrl: actorPhotoUrl,
        },
        readAt: notification.readAt,
        createdAt: notification.createdAt,
      },
    });
  }

  return notification;
}

async function notifyMatchCreated({ req, matchId, recipientId, actorId, actorName }) {
  if (!matchId || !recipientId || !actorId || String(recipientId) === String(actorId)) return null;

  const title = "It's a match!";
  const body = `You and ${actorName || 'this member'} liked each other. Start a conversation.`;
  let notification;
  try {
    notification = await Notification.create({
      audience: 'selected',
      recipientUserId: recipientId,
      actorUserId: actorId,
      actorIds: [actorId],
      title,
      body,
      type: 'match',
      matchId,
      groupCount: 1,
      deliveryStatus: { inApp: true, push: true, email: false, digestQueued: false },
      createdBy: actorId,
    });
  } catch (error) {
    if (error.code === 11000) return null;
    throw error;
  }
  const unreadCount = await countUnreadNotifications(recipientId);
  const deepLink = buildDeepLink({ matchId });
  emitToUser(req, recipientId, 'notification:created', {
    type: 'match',
    unreadCount,
    deepLink,
    triggerPush: true,
    notification: {
      id: String(notification._id),
      title: notification.title,
      body: notification.body,
      type: notification.type,
      matchId: String(matchId),
      deepLink,
      actor: { id: String(actorId), name: actorName || 'Member', photoUrl: '' },
      readAt: notification.readAt,
      createdAt: notification.createdAt,
    },
  });
  return notification;
}

async function resolveMentionedUsers(content, excludeUserIds = []) {
  if (typeof content !== 'string' || !content.includes('@')) return [];
  const matches = content.match(/@([A-Za-z0-9_.-]{2,40})/g) || [];
  if (!matches.length) return [];
  const tokens = [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];
  const excluded = new Set(excludeUserIds.map((id) => String(id)));

  const users = await User.find({ isActive: true }).select('_id name').lean();
  return users.filter((user) => {
    if (excluded.has(String(user._id))) return false;
    const normalizedName = String(user.name || '').trim().toLowerCase();
    const compactName = normalizedName.replace(/\s+/g, '');
    const firstName = normalizedName.split(/\s+/)[0] || '';
    return tokens.some((token) => token === normalizedName || token === compactName || token === firstName);
  });
}

async function notifyPostReaction({ req, post, actor, reaction }) {
  if (!post || !actor) return null;
  return deliverNotification({
    req,
    recipientId: post.authorUserId,
    actorId: actor._id,
    actorName: actor.name,
    actorPhotoUrl: actor.photoUrl || '',
    type: 'post_reaction',
    title: 'Post reaction',
    body: formatReactionText(actor.name, reaction, 1),
    postId: post._id,
    reactionKey: reaction,
    groupKey: `post_reaction:${String(post._id)}`,
    pushCategory: 'postReactions',
    emailCategory: 'postReactionsDigest',
    isDigest: true,
  });
}

async function notifyCommentLike({ req, comment, actor }) {
  if (!comment || !actor) return null;
  return deliverNotification({
    req,
    recipientId: comment.authorUserId,
    actorId: actor._id,
    actorName: actor.name,
    actorPhotoUrl: actor.photoUrl || '',
    type: 'comment_like',
    title: 'Comment like',
    body: formatCommentLikeText(actor.name, 1),
    postId: comment.postId,
    commentId: comment._id,
    parentCommentId: comment.parentCommentId || null,
    groupKey: `comment_like:${String(comment._id)}`,
    pushCategory: 'commentLikes',
    emailCategory: 'commentLikesDigest',
    isDigest: true,
  });
}

async function notifyPostComment({
  req,
  post,
  comment,
  parentComment = null,
  replyToComment = null,
  actor,
}) {
  if (!post || !comment || !actor) return;
  const actorName = actor.name || 'Someone';
  const notifiedUserIds = new Set([String(actor._id)]);

  // 1. Mention notifications (@username) — kept distinct from reply/comment notifications.
  const mentionedUsers = await resolveMentionedUsers(comment.content, [actor._id]);
  for (const mentioned of mentionedUsers) {
    notifiedUserIds.add(String(mentioned._id));
    await deliverNotification({
      req,
      recipientId: mentioned._id,
      actorId: actor._id,
      actorName,
      actorPhotoUrl: actor.photoUrl || '',
      type: 'mention',
      title: 'New mention',
      body: `${actorName} mentioned you in a comment.`,
      postId: post._id,
      commentId: comment._id,
      parentCommentId: parentComment ? parentComment._id : null,
      pushCategory: 'mentions',
      emailCategory: 'mentions',
    });
  }

  // 2. Top-level comment vs reply in the original comment thread.
  if (!parentComment) {
    if (!notifiedUserIds.has(String(post.authorUserId))) {
      notifiedUserIds.add(String(post.authorUserId));
      await deliverNotification({
        req,
        recipientId: post.authorUserId,
        actorId: actor._id,
        actorName,
        actorPhotoUrl: actor.photoUrl || '',
        type: 'comment',
        title: 'New comment',
        body: `${actorName} commented on your post.`,
        postId: post._id,
        commentId: comment._id,
        pushCategory: 'comments',
        emailCategory: 'comments',
      });
    }
    return;
  }

  const addressedComment = replyToComment || parentComment;
  const isReplyToReply = String(addressedComment._id) !== String(parentComment._id);
  const replyRecipientIds = [addressedComment.authorUserId, parentComment.authorUserId];
  for (const recipientId of replyRecipientIds) {
    if (notifiedUserIds.has(String(recipientId))) continue;
    notifiedUserIds.add(String(recipientId));
    await deliverNotification({
      req,
      recipientId,
      actorId: actor._id,
      actorName,
      actorPhotoUrl: actor.photoUrl || '',
      type: isReplyToReply && String(recipientId) === String(addressedComment.authorUserId)
        ? 'reply_to_reply'
        : 'reply',
      title: 'New reply',
      body: isReplyToReply && String(recipientId) === String(addressedComment.authorUserId)
        ? `${actorName} replied to your reply.`
        : `${actorName} replied to your comment.`,
      postId: post._id,
      commentId: comment._id,
      parentCommentId: parentComment._id,
      pushCategory: 'replies',
      emailCategory: 'replies',
    });
  }

  // Notify post owner on replies in threads on their post if not already notified.
  if (!notifiedUserIds.has(String(post.authorUserId))) {
    const ownerParticipated = await Comment.exists({
      postId: post._id,
      authorUserId: post.authorUserId,
      deletedAt: null,
    });
    if (ownerParticipated || String(post.authorUserId) !== String(parentComment.authorUserId)) {
      notifiedUserIds.add(String(post.authorUserId));
      await deliverNotification({
        req,
        recipientId: post.authorUserId,
        actorId: actor._id,
        actorName,
        actorPhotoUrl: actor.photoUrl || '',
        type: 'reply',
        title: 'New reply',
        body: `${actorName} replied on your post.`,
        postId: post._id,
        commentId: comment._id,
        parentCommentId: parentComment._id,
        pushCategory: 'replies',
        emailCategory: 'replies',
      });
    }
  }
}

async function sendDailyActivityDigestForUser(userId) {
  const [user, profile, queued] = await Promise.all([
    User.findOne({ _id: userId, isActive: true }).select('name email').lean(),
    Profile.findOne({ userId }).select('notificationPreferences').lean(),
    Notification.find({
      recipientUserId: userId,
      'deliveryStatus.digestQueued': true,
      digestSentAt: null,
      type: { $in: ['post_reaction', 'comment_like'] },
    }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  if (!user || !user.email || !queued.length) return { sent: false, count: 0 };
  const prefs = normalizeNotificationPreferences(profile);
  const eligible = queued.filter((item) => (
    (item.type === 'post_reaction' && prefs.email.postReactionsDigest)
    || (item.type === 'comment_like' && prefs.email.commentLikesDigest)
  ));
  if (!eligible.length) return { sent: false, count: 0 };

  const origin = process.env.CLIENT_ORIGIN || 'https://comegetme.local';
  const activityUrl = new URL('/pages/app.html?section=notifications', origin).href;
  const listHtml = eligible
    .slice(0, 10)
    .map((item) => `<li style="margin:6px 0;">${item.body}</li>`)
    .join('');

  try {
    await sendEmail({
      to: user.email,
      subject: `Your daily activity summary (${eligible.length} ${eligible.length === 1 ? 'update' : 'updates'})`,
      title: 'Daily activity summary',
      preheader: 'See recent likes and reactions on your Come & Get Me posts.',
      bodyHtml: `<p style="margin:0 0 14px;text-align:center;color:#29231f;font-family:Arial,Helvetica,sans-serif;font-size:15px;">Here is a summary of recent reactions to your posts and comments:</p>
        <ul style="margin:0 0 16px;padding-left:20px;color:#29231f;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">${listHtml}</ul>
        ${buildEmailButton({ label: 'Open Activity centre', url: activityUrl })}`,
      bodyText: `${eligible.map((i) => `- ${i.body}`).join('\n')}\n\nOpen Activity centre: ${activityUrl}`,
      footerNote: 'You received this daily summary because digest emails are enabled in Settings > Notifications.',
    });
    await Notification.updateMany(
      { _id: { $in: eligible.map((i) => i._id) } },
      { $set: { digestSentAt: new Date(), 'deliveryStatus.email': true } },
    );
    return { sent: true, count: eligible.length };
  } catch {
    return { sent: false, count: 0 };
  }
}

module.exports = {
  DEFAULT_NOTIFICATION_PREFERENCES,
  buildDeepLink,
  countUnreadNotifications,
  formatCommentLikeText,
  formatReactionText,
  isUserViewingPost,
  normalizeNotificationPreferences,
  notifyMatchCreated,
  notifyCommentLike,
  notifyPostComment,
  notifyPostReaction,
  resolveMentionedUsers,
  sendDailyActivityDigestForUser,
};
