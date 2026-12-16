import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Suspense } from 'react';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { DateSearchWidget } from '@/components/booking/DateSearchWidget';
import { LoadingLink } from '@/components/ui/LoadingLink';
import { getActivePromotion, getRoomTypes } from '@/lib/lodgecore';

export const metadata: Metadata = {
  title: 'Stanzel Grand Resort — Luxury Hospitality in Nigeria',
  description:
    'Experience world-class luxury at Stanzel Grand Resort. Premium guest rooms, fine dining, and seamless hospitality.',
};

// The rooms page is runtime-rendered because the catalogue comes from the
// server-only LodgeCore key. Keep the API response cached for one hour inside
// getRoomTypes(), but do not permanently ISR-cache an empty fallback when the
// API is briefly unavailable during a build or deployment.
export const dynamic = 'force-dynamic';

const CONFIRMED_FACILITIES = [
  {
    id: 'restaurant',
    title: 'Restaurant & Bar',
    description:
      'Nigerian and continental cuisine in a refined setting. Our full-service restaurant and bar serves breakfast through evening dining.',
    icon: '🍽️',
    image: '/images/restaurant.jpg',
    href: '/dining',
  },
  {
    id: 'pool',
    title: 'Swimming Pool',
    description:
      'Unwind beside our resort swimming pool, surrounded by manicured tropical gardens and tranquil atmosphere.',
    icon: '🏊',
    image: '/images/pool-evening.jpg',
    href: '/facilities',
  },
  {
    id: 'rooms',
    title: 'Premium Accommodations',
    description:
      'Thoughtfully designed guest rooms and suites with king beds, modern climate control, work desk, and en-suite amenities.',
    icon: '🛏️',
    image: '/images/room-suite.jpg',
    href: '/rooms',
  },
];

const GALLERY_IMAGES = [
  { src: '/images/hero-entrance.jpg', alt: 'Stanzel Grand Resort entrance' },
  { src: '/images/room-suite.jpg', alt: 'Stanzel Grand Resort premium guest room with king bed' },
  { src: '/images/restaurant.jpg', alt: 'Stanzel Grand Resort restaurant dining room' },
  { src: '/images/pool-evening.jpg', alt: 'Resort swimming pool at dusk' },
];

export default async function HomePage() {
  // Room inventory and promotions are independent. A promotion outage must
  // never hide the live room catalogue, and vice versa.
  const [roomsResult, promotionResult] = await Promise.allSettled([
    getRoomTypes(),
    getActivePromotion(),
  ]);
  const rooms = roomsResult.status === 'fulfilled' ? roomsResult.value.data : [];
  const breakfastIncluded = roomsResult.status === 'fulfilled' && roomsResult.value.breakfastIncluded === true;
  const promotion = promotionResult.status === 'fulfilled' ? promotionResult.value.promotion : null;
  if (roomsResult.status === 'rejected') console.error('[Stanzel home] LodgeCore room catalogue request failed', roomsResult.reason);
  if (promotionResult.status === 'rejected') console.error('[Stanzel home] LodgeCore promotion request failed', promotionResult.reason);

  return (
    <>
      <Header />
      <main id="main-content">

        {/* ── Hero ─────────────────────────────────────────────── */}
        <section
          id="hero"
          className="home-hero"
          aria-label="Hero — Stanzel Grand Resort"
          style={{
            position: 'relative',
            minHeight: '100svh',
            display: 'flex',
            alignItems: 'center',
            overflow: 'hidden',
            background: 'var(--color-green-dark)',
          }}
        >
          {/* Background image */}
          <Image
            className="home-hero__image"
            src="/images/hero-entrance.jpg"
            alt="Stanzel Grand Resort — grand entrance at golden hour"
            fill
            priority
            quality={85}
            sizes="100vw"
          />

          {/* Gradient overlay */}
          <div className="home-hero__overlay" style={{
            position: 'absolute', inset: 0,
          }} />

          {/* Content */}
          <div className="container home-hero__content" style={{
            position: 'relative', zIndex: 2,
            paddingTop: 'calc(var(--nav-height) + var(--space-12))',
            paddingBottom: 'var(--space-24)',
          }}>
            <div style={{ maxWidth: '720px' }}>
              <p className="eyebrow animate-fade-in-up" style={{ color: 'var(--color-gold)', marginBottom: 'var(--space-5)' }}>
                Welcome to Stanzel Grand Resort
              </p>
              <h1
                className="animate-fade-in-up delay-100"
                style={{ color: 'var(--color-ivory)', fontWeight: 300, lineHeight: 1.1 }}
              >
                Where Luxury<br />
                <em style={{ fontStyle: 'italic', color: 'var(--color-gold)' }}>Meets</em> Warmth
              </h1>
              <p className="animate-fade-in-up delay-200" style={{
                fontSize: 'var(--text-xl)', color: 'rgba(250,248,244,0.8)',
                marginTop: 'var(--space-6)', marginBottom: 'var(--space-10)',
                maxWidth: '560px', lineHeight: 1.6,
              }}>
                An oasis of refined hospitality, curated dining, and genuine Nigerian welcome — crafted for guests who expect the extraordinary.
              </p>
              <div className="animate-fade-in-up delay-300"
                style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
                <LoadingLink href="/booking" className="btn btn-primary btn-lg" loadingLabel="Opening booking…">
                  Reserve Your Stay
                </LoadingLink>
                <LoadingLink href="/rooms" className="btn btn-outline-light btn-lg" loadingLabel="Opening rooms…">
                  Explore Rooms
                </LoadingLink>
              </div>
            </div>

            {/* Booking widget */}
            <div className="animate-fade-in-up delay-400" style={{ marginTop: 'var(--space-12)', maxWidth: '860px' }}>
              <Suspense fallback={null}>
                <DateSearchWidget />
              </Suspense>
            </div>
          </div>

          {/* Scroll indicator */}
          <div className="home-hero__scroll" style={{
            position: 'absolute', bottom: 'var(--space-8)', left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: 'var(--space-2)', color: 'rgba(250,248,244,0.5)',
          }}>
            <span style={{ fontSize: 'var(--text-xs)', letterSpacing: '0.15em', textTransform: 'uppercase' }}>
              Discover
            </span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>
        </section>

        {/* ── Intro Band ─────────────────────────────────────────── */}
        <section aria-label="Resort introduction" style={{
          background: 'var(--color-green)',
          padding: 'var(--space-12) 0',
        }}>
          <div className="container" style={{ textAlign: 'center' }}>
            <p style={{
              fontFamily: 'var(--font-serif)',
              fontSize: 'clamp(1.2rem, 2.5vw, 1.6rem)',
              fontStyle: 'italic',
              fontWeight: 300,
              color: 'rgba(250,248,244,0.9)',
              maxWidth: '680px',
              margin: '0 auto',
              lineHeight: 1.6,
            }}>
              "A sanctuary of elegance where every detail is crafted to exceed your expectations."
            </p>
          </div>
        </section>

        {/* ── Featured Rooms ────────────────────────────────────── */}
        <section id="rooms" className="section home-room-section" aria-labelledby="rooms-heading">
            <div className="container">
              <div className="home-room-heading">
                <div className="section-header" style={{ marginBottom: 0 }}>
                  <p className="eyebrow">The Stanzel stay collection</p>
                  <h2 id="rooms-heading">Find your room</h2>
                  <span className="gold-divider" />
                  <p>Compare every available room type at a glance — transparent nightly pricing, occupancy, and the amenities that matter before you book.</p>
                </div>
                <div className="home-room-heading__aside">
                  <span className="home-room-heading__count">{rooms.length ? `${rooms.length} room type${rooms.length === 1 ? '' : 's'}` : 'Live room catalogue'}</span>
                  <Link href="/offers" className="home-room-heading__link">View offers <span aria-hidden="true">↗</span></Link>
                </div>
              </div>
              {rooms.length > 0 ? <>
                <div className="home-room-grid">
                {rooms.map((room) => (
                  <article key={room.id} className="card home-room-card" aria-label={room.name}>
                    <div className="home-room-card__image">
                      {room.photos?.[0] ? (
                        <Image
                          src={room.photos[0]}
                          alt={room.name}
                          fill
                          style={{ objectFit: 'cover', transition: 'transform var(--duration-lg) var(--ease)' }}
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="room-img"
                        />
                      ) : (
                        <Image
                          src="/images/room-suite.jpg"
                          alt={room.name}
                          fill
                          style={{ objectFit: 'cover' }}
                          sizes="(max-width: 768px) 100vw, 33vw"
                        />
                      )}
                      {promotion && (
                        <div className="home-room-card__promotion">
                          <span className="home-room-card__promotion-mark" aria-hidden="true">✦</span>
                          <span>{promotion.discountBps / 100}% off</span>
                        </div>
                      )}
                      <div style={{
                        position: 'absolute', bottom: 'var(--space-4)', left: 'var(--space-4)',
                      }}>
                        <span className="badge badge-gold">Up to {room.maxOccupancy} guests</span>
                      </div>
                    </div>
                    <div className="card-body">
                      <div className="home-room-card__title-row">
                        <h3 style={{ fontSize: 'var(--text-xl)', marginBottom: 'var(--space-3)' }}>{room.name}</h3>
                      </div>
                      {promotion && (
                        <div className="home-room-card__offer" aria-label="Current promotion">
                          <strong>Enjoy {promotion.discountBps / 100}% off your stay</strong>
                          {promotion.minimumNights > 1 && <span>On qualifying stays of {promotion.minimumNights}+ nights</span>}
                        </div>
                      )}
                      {room.description && (
                        <p style={{ fontSize: 'var(--text-sm)', marginBottom: 'var(--space-4)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {room.description}
                        </p>
                      )}
                      {room.amenities?.length > 0 && (
                        <div className="home-room-card__amenities" aria-label="Room amenities">
                          {room.amenities.map((a) => (
                            <span key={a} style={{
                              fontSize: 'var(--text-xs)', padding: '3px 10px',
                              background: 'var(--color-ivory-dark)', borderRadius: '999px',
                              color: 'var(--text-muted)',
                            }}>
                              {a}
                            </span>
                          ))}
                        </div>
                      )}
                      {breakfastIncluded && (
                        <div className="home-room-card__breakfast">
                          <span aria-hidden="true">✓</span>
                          <span>Complimentary breakfast included</span>
                        </div>
                      )}
                      <div className="home-room-card__footer">
                        <div className="home-room-card__price">
                          {promotion && promotion.minimumNights <= 1 ? (
                            <>
                              <span className="home-room-card__price-was">{room.currency} {Number(room.baseRate).toLocaleString()}</span>
                              <p>{room.currency} {(Number(room.baseRate) * (1 - promotion.discountBps / 10000)).toLocaleString(undefined, { maximumFractionDigits: 0 })}<span>/night</span></p>
                            </>
                          ) : (
                            <p>{room.currency} {Number(room.baseRate).toLocaleString()}<span>/night</span></p>
                          )}
                        </div>
                        <LoadingLink href="/booking" className="btn btn-secondary btn-sm" loadingLabel="Loading…">Check dates</LoadingLink>
                      </div>
                    </div>
                  </article>
                ))}
                </div>
                <div className="home-room-section__footer">
                  <Link href="/rooms" className="btn btn-outline-dark btn-lg">View All Rooms &amp; Suites</Link>
                  <p>Live availability, applicable discounts, and final rates are confirmed after you choose your dates.</p>
                </div>
              </> : (
                <div className="home-room-empty">
                  <span className="home-room-empty__mark" aria-hidden="true">✦</span>
                  <div>
                    <h3>Our rooms are ready for your stay.</h3>
                    <p>Room details and live rates are being refreshed. Check availability to see the latest room options, prices, amenities, and applicable offers.</p>
                  </div>
                  <div className="home-room-empty__actions">
                    <Link href="/booking" className="btn btn-primary">Check availability</Link>
                    <Link href="/contact" className="btn btn-outline-dark">Contact reservations</Link>
                  </div>
                </div>
              )}
            </div>
          </section>

        {/* ── Facilities ────────────────────────────────────────── */}
        <section id="facilities" className="section" aria-labelledby="facilities-heading"
          style={{ background: 'var(--color-ivory-dark)' }}>
          <div className="container">
            <div className="section-header center" style={{ marginBottom: 'var(--space-16)' }}>
              <p className="eyebrow">The Resort</p>
              <h2 id="facilities-heading">Resort Facilities</h2>
              <span className="gold-divider gold-divider-center" />
              <p>From fine dining to leisure, every aspect of your stay at Stanzel Grand Resort is crafted with care.</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 'var(--space-8)' }}>
              {CONFIRMED_FACILITIES.map(({ id, title, description, image, href }) => (
                <Link key={id} href={href} style={{ display: 'block', textDecoration: 'none' }}>
                  <article
                    style={{
                      position: 'relative', height: '400px', borderRadius: 'var(--radius-xl)',
                      overflow: 'hidden', cursor: 'pointer',
                    }}
                  >
                    <Image
                      src={image}
                      alt={title}
                      fill
                      style={{
                        objectFit: 'cover',
                        objectPosition: id === 'pool' ? 'center 35%' : id === 'rooms' ? 'center 45%' : id === 'restaurant' ? 'center 40%' : 'center',
                        transition: 'transform var(--duration-lg) var(--ease)',
                      }}
                      sizes="(max-width: 768px) 100vw, 33vw"
                    />
                    <div style={{
                      position: 'absolute', inset: 0,
                      background: 'linear-gradient(to top, rgba(16,38,32,0.9) 0%, rgba(16,38,32,0.1) 50%)',
                    }} />
                    <div style={{
                      position: 'absolute', bottom: 0, left: 0, right: 0,
                      padding: 'var(--space-8)',
                    }}>
                      <h3 style={{ color: 'var(--color-ivory)', fontSize: 'var(--text-2xl)', marginBottom: 'var(--space-3)' }}>
                        {title}
                      </h3>
                      <p style={{ color: 'rgba(250,248,244,0.75)', fontSize: 'var(--text-sm)', lineHeight: 1.6 }}>
                        {description}
                      </p>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)',
                        marginTop: 'var(--space-5)',
                        fontFamily: 'var(--font-sans)', fontSize: 'var(--text-xs)',
                        fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase',
                        color: 'var(--color-gold)',
                      }}>
                        Discover
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M5 12h14M12 5l7 7-7 7" />
                        </svg>
                      </span>
                    </div>
                  </article>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ── Dining highlight ─────────────────────────────────── */}
        <section id="dining" className="section" aria-labelledby="dining-heading">
          <div className="container">
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: 'var(--space-16)',
              alignItems: 'center',
            }}>
              <div>
                <p className="eyebrow">Culinary Experience</p>
                <h2 id="dining-heading">Restaurant &amp; Bar</h2>
                <span className="gold-divider" />
                <p style={{ marginBottom: 'var(--space-6)' }}>
                  Our restaurant celebrates the richness of Nigerian cuisine alongside continental classics.
                  An extensive bar stocks a curated selection of wines, champagnes, spirits and craft cocktails —
                  perfect for a sundowner or a celebratory evening.
                </p>
                <p style={{ marginBottom: 'var(--space-8)' }}>
                  Whether you are starting your day with a continental breakfast or ending it with pepper soup
                  and fine Scotch, our culinary team delivers every dish with precision and warmth.
                </p>
                <Link href="/dining" className="btn btn-secondary">
                  View Dining &amp; Menu
                </Link>
              </div>
              <div style={{ position: 'relative', height: '480px', borderRadius: 'var(--radius-2xl)', overflow: 'hidden' }}>
                <Image
                  src="/images/restaurant.jpg"
                  alt="Stanzel Grand Resort restaurant dining room"
                  fill
                  style={{ objectFit: 'cover', objectPosition: 'center 40%' }}
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ── Corporate stays ───────────────────────────────────── */}
        <section id="corporate" aria-labelledby="corporate-heading" style={{ background: 'var(--color-green-dark)', padding: 'var(--space-24) 0' }}>
          <div className="container">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 'var(--space-16)', alignItems: 'center' }}>
              <div>
                <p className="eyebrow" style={{ color: 'var(--color-gold-light)' }}>For organisations &amp; business travellers</p>
                <h2 id="corporate-heading" style={{ color: 'var(--color-ivory)', marginTop: 'var(--space-4)' }}>A better way to arrange every business stay.</h2>
                <span className="gold-divider" />
                <p style={{ color: 'rgba(250,248,244,0.75)', lineHeight: 1.75, maxWidth: 560 }}>
                  From executive visits to team travel, Stanzel corporate services bring dependable rooms, preferred rates and a seamless booking relationship together in one place.
                </p>
                <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', marginTop: 'var(--space-8)' }}>
                  <Link href="/corporate/apply" className="btn btn-primary">Apply for corporate booking</Link>
                  <Link href="/corporate" className="btn btn-outline-light">Explore corporate services</Link>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 14 }}>
                {[
                  ['01', 'Preferred accommodation', 'Comfortable rooms and attentive service for your people.'],
                  ['02', 'Commercial clarity', 'Approved rates and arrangements designed around your travel needs.'],
                  ['03', 'Connected support', 'A dedicated corporate relationship from booking through arrival.'],
                ].map(([number, title, description]) => (
                  <div key={number} style={{ display: 'flex', gap: 18, alignItems: 'flex-start', padding: '18px 0', borderBottom: '1px solid rgba(250,248,244,0.12)' }}>
                    <span style={{ color: 'var(--color-gold)', fontFamily: 'var(--font-serif)', fontSize: 25, lineHeight: 1 }}>{number}</span>
                    <div><h3 style={{ color: 'var(--color-ivory)', fontSize: 'var(--text-lg)' }}>{title}</h3><p style={{ color: 'rgba(250,248,244,0.62)', fontSize: 'var(--text-sm)', marginTop: 5 }}>{description}</p></div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── Gallery strip ─────────────────────────────────────── */}
        <section id="gallery" className="section" aria-labelledby="gallery-heading"
          style={{ background: 'var(--color-ivory-dark)' }}>
          <div className="container">
            <div className="section-header center" style={{ marginBottom: 'var(--space-12)' }}>
              <p className="eyebrow">Visual Journey</p>
              <h2 id="gallery-heading">The Resort in Pictures</h2>
              <span className="gold-divider gold-divider-center" />
            </div>
            <div className="home-gallery-grid">
              {GALLERY_IMAGES.map(({ src, alt }, i) => (
                <div key={i} style={{
                  position: 'relative',
                  gridRow: i === 0 ? 'span 2' : 'span 1',
                  overflow: 'hidden',
                }}
                >
                  <Image src={src} alt={alt} fill style={{ objectFit: 'cover', transition: 'transform var(--duration-lg) var(--ease)' }}
                    sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, 33vw" />
                </div>
              ))}
            </div>
            <div style={{ textAlign: 'center', marginTop: 'var(--space-10)' }}>
              <Link href="/gallery" className="btn btn-outline-dark">View Full Gallery</Link>
            </div>
          </div>
        </section>

        {/* ── Final CTA ─────────────────────────────────────────── */}
        <section id="cta" aria-labelledby="cta-heading"
          style={{ background: 'var(--color-green)', padding: 'var(--space-24) 0' }}>
          <div className="container" style={{ textAlign: 'center' }}>
            <p className="eyebrow" style={{ color: 'var(--color-gold)' }}>Begin Your Journey</p>
            <h2 id="cta-heading" style={{ color: 'var(--color-ivory)', marginTop: 'var(--space-4)' }}>
              Reserve Your Stay
            </h2>
            <span className="gold-divider gold-divider-center" style={{ opacity: 0.4 }} />
            <p style={{
              color: 'rgba(250,248,244,0.7)',
              fontSize: 'var(--text-lg)',
              maxWidth: '520px',
              margin: '0 auto var(--space-10)',
            }}>
              Experience the warmth of Stanzel Grand Resort. Check availability and book directly for the best rates.
            </p>
            <div style={{ display: 'flex', gap: 'var(--space-4)', justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link href="/booking" className="btn btn-primary btn-lg">
                Check Availability
              </Link>
              <Link href="/contact" className="btn btn-outline-light btn-lg">
                Contact Us
              </Link>
            </div>
          </div>
        </section>

      </main>
      <Footer />

      <style>{`
        .room-img:hover { transform: scale(1.04); }
      `}</style>
    </>
  );
}
