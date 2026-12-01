import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { commentsApi } from '../lib/comments.js'
import { fmtDateTime } from '../lib/format.js'

export default function ServiceComments({ serviceId, user }) {
  const [comments, setComments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Form tạo comment mới
  const [newContent, setNewContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  // Form trả lời (reply)
  const [activeReplyId, setActiveReplyId] = useState(null)
  const [replyContent, setReplyContent] = useState('')
  const [replySubmitting, setReplySubmitting] = useState(false)
  const [replyError, setReplyError] = useState('')

  // Trạng thái xóa
  const [deletingId, setDeletingId] = useState(null)

  const loadComments = async () => {
    try {
      const res = await commentsApi.list(serviceId)
      setComments(res.comments || [])
    } catch (err) {
      setError(err.message || 'Không thể tải bình luận.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!serviceId) return
    loadComments()
  }, [serviceId])

  // Gửi bình luận mới
  const handleCreateComment = async (e) => {
    e.preventDefault()
    const content = newContent.trim()
    if (content.length < 2) {
      setFormError('Nội dung câu hỏi phải có ít nhất 2 ký tự.')
      return
    }

    setSubmitting(true)
    setFormError('')
    try {
      const res = await commentsApi.create(serviceId, content)
      setComments((prev) => [{ ...res.comment, replies: [] }, ...prev])
      setNewContent('')
    } catch (err) {
      setFormError(err.message || 'Không thể gửi bình luận. Vui lòng thử lại.')
    } finally {
      setSubmitting(false)
    }
  }

  // Gửi trả lời
  const handleSendReply = async (parentId) => {
    const content = replyContent.trim()
    if (content.length < 2) {
      setReplyError('Nội dung trả lời phải có ít nhất 2 ký tự.')
      return
    }

    setReplySubmitting(true)
    setReplyError('')
    try {
      const res = await commentsApi.reply(parentId, content)
      setComments((prev) =>
        prev.map((c) => {
          if (c.id === parentId) {
            return {
              ...c,
              replyCount: (c.replyCount || 0) + 1,
              replies: [...(c.replies || []), res.comment],
            }
          }
          return c
        }),
      )
      setActiveReplyId(null)
      setReplyContent('')
    } catch (err) {
      setReplyError(err.message || 'Không thể gửi câu trả lời. Vui lòng thử lại.')
    } finally {
      setReplySubmitting(false)
    }
  }

  // Xóa bình luận hoặc trả lời
  const handleDelete = async (commentId, parentId = null) => {
    if (!window.confirm('Bạn có chắc chắn muốn xoá bình luận này?')) return

    setDeletingId(commentId)
    try {
      await commentsApi.remove(commentId)
      if (parentId) {
        // Xóa reply bên trong 1 comment cha
        setComments((prev) =>
          prev.map((c) => {
            if (c.id === parentId) {
              return {
                ...c,
                replyCount: Math.max(0, (c.replyCount || 1) - 1),
                replies: (c.replies || []).filter((r) => r.id !== commentId),
              }
            }
            return c
          }),
        )
      } else {
        // Xóa comment cha
        setComments((prev) => prev.filter((c) => c.id !== commentId))
      }
    } catch (err) {
      alert(err.message || 'Không thể xoá bình luận.')
    } finally {
      setDeletingId(null)
    }
  }

  const getRoleBadge = (role) => {
    if (role === 'admin') {
      return <span className="comment-role comment-role--admin">Quản trị viên</span>
    }
    if (role === 'repairman') {
      return <span className="comment-role comment-role--repairman">Thợ kỹ thuật</span>
    }
    return <span className="comment-role comment-role--customer">Khách hàng</span>
  }

  return (
    <section className="service-block service-qa">
      <h2 className="service-block__title">Hỏi đáp ({comments.length})</h2>

      {user ? (
        <form onSubmit={handleCreateComment} className="qa-form">
          <p className="qa-form__meta">
            Hỏi với tư cách <strong>{user.displayName || user.email}</strong>
          </p>
          <div className="field">
            <div className="field__control">
              <textarea
                rows="2"
                aria-label="Nội dung câu hỏi"
                placeholder="Câu hỏi của bạn về dịch vụ này…"
                value={newContent}
                onChange={(e) => {
                  setNewContent(e.target.value)
                  setFormError('')
                }}
                disabled={submitting}
              />
            </div>
            {formError && <span className="field__error">{formError}</span>}
          </div>
          <div className="qa-form__actions">
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              disabled={submitting || !newContent.trim()}
            >
              {submitting ? 'Đang gửi…' : 'Gửi câu hỏi'}
            </button>
          </div>
        </form>
      ) : (
        <div className="qa-login">
          <i className="fa-solid fa-comments" aria-hidden="true" />
          <p>
            <Link to="/login">Đăng nhập</Link> để đặt câu hỏi.
          </p>
        </div>
      )}

      <div className="qa-list">
        {loading ? (
          <p className="qa-loading">Đang tải bình luận…</p>
        ) : error ? (
          <div className="alert alert--error" role="alert">
            <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : comments.length === 0 ? (
          <div className="qa-empty">
            <i className="fa-solid fa-comments" aria-hidden="true" />
            <span>Chưa có câu hỏi nào.</span>
          </div>
        ) : (
          comments.map((comment) => {
            const isAuthor = user?.uid === comment.authorUid
            const isAdmin = user?.role === 'admin'
            const canDelete = isAuthor || isAdmin
            const isReplying = activeReplyId === comment.id

            return (
              <article key={comment.id} className="qa-comment">
                <div className={`qa-avatar qa-avatar--${comment.authorRole || 'customer'}`}>
                  {(comment.authorName || 'U').charAt(0).toUpperCase()}
                </div>

                <div className="qa-comment__body">
                  <div className="qa-meta">
                    <span className="qa-author">{comment.authorName}</span>
                    {getRoleBadge(comment.authorRole)}
                    <span className="qa-time">{fmtDateTime(comment.createdAt)}</span>
                  </div>

                  <p className="qa-content">{comment.content}</p>

                  <div className="qa-actions">
                    {user && (
                      <button
                        type="button"
                        className="qa-icon-btn"
                        aria-label={isReplying ? 'Đóng ô trả lời' : 'Trả lời bình luận'}
                        title={isReplying ? 'Đóng' : 'Trả lời'}
                        onClick={() => {
                          if (isReplying) {
                            setActiveReplyId(null)
                            setReplyContent('')
                          } else {
                            setActiveReplyId(comment.id)
                            setReplyContent('')
                            setReplyError('')
                          }
                        }}
                      >
                        <i
                          className={`fa-solid ${isReplying ? 'fa-xmark' : 'fa-reply'}`}
                          aria-hidden="true"
                        />
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        className="qa-icon-btn qa-icon-btn--danger"
                        aria-label="Xoá bình luận"
                        title="Xoá"
                        onClick={() => handleDelete(comment.id)}
                        disabled={deletingId === comment.id}
                      >
                        <i className="fa-solid fa-trash" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {isReplying && (
                    <div className="qa-reply-form">
                      <div className="field">
                        <div className="field__control">
                          <textarea
                            rows="2"
                            aria-label={`Trả lời ${comment.authorName}`}
                            placeholder={`Trả lời @${comment.authorName}…`}
                            value={replyContent}
                            onChange={(e) => {
                              setReplyContent(e.target.value)
                              setReplyError('')
                            }}
                            disabled={replySubmitting}
                            autoFocus
                          />
                        </div>
                        {replyError && <span className="field__error">{replyError}</span>}
                      </div>
                      <div className="qa-reply-form__actions">
                        <button
                          type="button"
                          className="btn btn--outline btn--sm"
                          onClick={() => {
                            setActiveReplyId(null)
                            setReplyContent('')
                          }}
                          disabled={replySubmitting}
                        >
                          Huỷ
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => handleSendReply(comment.id)}
                          disabled={replySubmitting || !replyContent.trim()}
                        >
                          {replySubmitting ? 'Đang gửi…' : 'Gửi'}
                        </button>
                      </div>
                    </div>
                  )}

                  {comment.replies && comment.replies.length > 0 && (
                    <div className="qa-replies">
                      {comment.replies.map((reply) => {
                        const canDeleteReply =
                          user?.uid === reply.authorUid || user?.role === 'admin'

                        return (
                          <div key={reply.id} className="qa-reply">
                            <div
                              className={`qa-avatar qa-avatar--sm qa-avatar--${reply.authorRole || 'customer'}`}
                            >
                              {(reply.authorName || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div className="qa-reply__body">
                              <div className="qa-meta">
                                <span className="qa-author">{reply.authorName}</span>
                                {getRoleBadge(reply.authorRole)}
                                <span className="qa-time">{fmtDateTime(reply.createdAt)}</span>
                              </div>
                              <p className="qa-content">{reply.content}</p>
                              {canDeleteReply && (
                                <div className="qa-actions">
                                  <button
                                    type="button"
                                    className="qa-icon-btn qa-icon-btn--danger"
                                    aria-label="Xoá trả lời"
                                    title="Xoá"
                                    onClick={() => handleDelete(reply.id, comment.id)}
                                    disabled={deletingId === reply.id}
                                  >
                                    <i className="fa-solid fa-trash" aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </article>
            )
          })
        )}
      </div>
    </section>
  )
}
