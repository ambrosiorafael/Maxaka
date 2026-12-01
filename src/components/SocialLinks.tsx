import { useEffect, useRef, useState } from 'react'

const socialLinks = [
  { name: 'Facebook', image: '/social/facebook_220200.png', url: 'https://www.facebook.com/profile.php?id=61596306417193' },
  { name: 'Instagram', image: '/social/instagram_174855.png', url: 'https://www.instagram.com/maxakajogo/' },
  { name: 'TikTok', image: '/social/tik-tok_4782345.png', url: 'https://www.tiktok.com/@maxakajogo' },
] as const

export default function SocialLinks() {
  const sectionRef = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const section = sectionRef.current
    if (!section || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true)
        observer.disconnect()
      }
    }, { threshold: 0, rootMargin: '0px 0px 48px 0px' })
    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  return (
    <section ref={sectionRef} className={`social-links${visible ? ' social-links-visible' : ''}`} aria-labelledby="social-links-title">
      <h2 id="social-links-title">SEGUE-NOS NAS REDES SOCIAIS</h2>
      <p>Faz parte da comunidade MAXAKA!</p>
      <div className="social-links-list">
        {socialLinks.map(({ name, image, url }) => (
          <a key={name} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${name} do MAXAKA (abre numa nova aba)`}>
            <img src={image} alt={name} width="40" height="40" />
            <span aria-hidden="true">{name}</span>
          </a>
        ))}
      </div>
      <p className="social-links-handle">@maxakajogo</p>
    </section>
  )
}
