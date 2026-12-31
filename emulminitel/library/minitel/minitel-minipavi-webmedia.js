"use strict"

/**
 * @file minitel-minipavi-webmedia.js
 * @author Jean-arthur Silve <contact@minipavi.fr>
 * @version 1.2
 *
 * Ajout des possibilités multimedia à l'émulateur si connecté à un serveur MiniPavi
 */

// Paramètres de résilience réseau
const WEBMEDIA_POLL_INTERVAL = 1200;
const WEBMEDIA_REQUEST_TIMEOUT = 10000;
const WEBMEDIA_MAX_RETRIES = 5;
const WEBMEDIA_RETRY_BASE_DELAY = 1000;
const WEBMEDIA_RETRY_MAX_DELAY = 10000;

function wait(ms) {
	return new Promise(resolve => setTimeout(resolve, ms));
}

function getRetryDelay(retryNumber) {
	return Math.min(
		WEBMEDIA_RETRY_BASE_DELAY * Math.pow(2, retryNumber),
		WEBMEDIA_RETRY_MAX_DELAY
	);
}

function isRetryableHttpStatus(status) {
	return status === 408 || status === 429 || status >= 500;
}


// insertion du script API Youtube
var tag = document.createElement('script');
tag.src = "https://www.youtube.com/iframe_api";
var firstScriptTag = document.getElementsByTagName('script')[0];
firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);

// insertion du script API Dailymotion
var tag = document.createElement('div');
tag.style = "display:none";
var tag2 = document.createElement('script');
tag2.src = "https://geo.dailymotion.com/player/x8lr5.js";
tag.appendChild(tag2);
var firstDivTag = document.getElementsByTagName('div')[0];
firstDivTag.parentNode.insertBefore(tag, firstDivTag);


document.addEventListener('contextmenu', function(e) {
	e.preventDefault();
});


/**
 * @namespace Minitel
 */
var Minitel = Minitel || {}


Minitel.MiniPaviWebMedia = class {

	constructor(container) {
		this.YTPlayer = null;
		this.DMPlayer = null;
		this.intervalId = null;
		this.isFetching = false;
		this.numKo = 0;
		this.container = container;
		this.lastEvent = '';
		this.YTready = false;
		this.callMiniPaviWM(container);

		var linkButton = container.getElementsByClassName('mpwb-linkButton');
		if (linkButton.length != 1)
			return;
		this.linkButton = linkButton.item(0);

		var audioPlayer = container.getElementsByClassName('mpwb-audioPlayer');
		if (audioPlayer.length != 1)
			return;
		this.audioPlayer = audioPlayer.item(0);

		var youtubePlayer = container.getElementsByClassName('mpwb-youtubePlayer');
		if (youtubePlayer.length != 1)
			return;
		this.youtubePlayer = youtubePlayer.item(0);

		this.dmPlayer = document.getElementById('dmPlayerId');
		this.dmPlayerOuter = document.getElementById('dmPlayerOuter');

		var videoPlayer = container.getElementsByClassName('mpwb-videoPlayer');
		if (videoPlayer.length != 1)
			return;
		this.videoPlayer = videoPlayer.item(0);

		var imgViewer = container.getElementsByClassName('mpwb-imgViewer');
		if (imgViewer.length != 1)
			return;
		this.imgViewer = imgViewer.item(0);

		this.linkButton.addEventListener('click', function() {
			const fileUrl = this.getAttribute('data-filename');
			const a = document.createElement('a');
			a.href = fileUrl;
			a.target = '_blank';
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
		});

		var mpwmClose = container.getElementsByClassName('mpwb-close');
		if (mpwmClose.length != 1)
			return;
		this.mpwmClose = mpwmClose.item(0);

		var that = this;
		this.mpwmClose.onclick = function() {
			that.stopYoutubePlayer(that.youtubePlayer);
			that.stopAudioPlayer(that.audioPlayer);
			that.stopVideoPlayer(that.videoPlayer);
			that.stopDmPlayer(that.dmPlayer, that.dmPlayerOuter);
			that.stopImgViewer(that.imgViewer);
			that.stopLinkButton(that.linkButton);
			that.closeButton(that.mpwmClose);
		}
	}


	async fetchMiniPavi(fullUrl, statusElement) {
		let lastError;

		for (let attempt = 0; attempt <= WEBMEDIA_MAX_RETRIES; attempt++) {
			const controller = new AbortController();
			const timeoutId = setTimeout(
				() => controller.abort(),
				WEBMEDIA_REQUEST_TIMEOUT
			);

			try {
				const response = await fetch(fullUrl, {
					method: 'GET',
					cache: 'no-store',
					signal: controller.signal
				});

				if (!response.ok) {
					const error = new Error(
						`Erreur HTTP ${response.status} : ${response.statusText}`
					);

					if (!isRetryableHttpStatus(response.status)) {
						error.retryable = false;
					}

					throw error;
				}

				return await response.json();

			} catch (error) {
				lastError = error;

				if (error.name === 'AbortError') {
					lastError = new Error(
						`Délai dépassé après ${WEBMEDIA_REQUEST_TIMEOUT / 1000} secondes`
					);
				}

				const canRetry =
					error.retryable !== false &&
					attempt < WEBMEDIA_MAX_RETRIES;

				if (!canRetry) {
					break;
				}

				const delay = getRetryDelay(attempt);

				if (statusElement) {
					statusElement.style.backgroundColor = "#d65204";
				}

				console.warn(
					`Webmedia : échec de la requête (tentative ${attempt + 1}/` +
					`${WEBMEDIA_MAX_RETRIES + 1}). Nouvelle tentative dans ` +
					`${delay / 1000} seconde(s).`,
					lastError
				);

				await wait(delay);

			} finally {
				clearTimeout(timeoutId);
			}
		}

		throw lastError;
	}


	callMiniPaviWM(container) {
		console.log("MiniPavi webmedia started");

		this.intervalId = setInterval(async () => {

			if (this.numKo >= 20 || this.isFetching) {
				return;
			}

			const elem = container.querySelector(
				'[data-minitel="minipaviwebmedia"]'
			);

			let sb = container.getElementsByClassName('mpwb-status');

			if (sb.length !== 1) {
				return;
			}

			sb = sb.item(0);

			if (elem === undefined || elem === null) {
				sb.style.backgroundColor = "#000000";
				console.log("MiniPavi webmedia undefined");
				return;
			}

			const pinValue = elem.getAttribute("data-pin");

			if (pinValue === "") {
				sb.style.backgroundColor = "#d65204";
				return;
			}

			const url = elem.getAttribute("data-url");

			this.isFetching = true;

			// Conserver l'événement jusqu'à ce qu'une requête aboutisse.
			const eventToSend = this.lastEvent;
			this.lastEvent = '';

			const params = new URLSearchParams({
				pin: pinValue,
				lastevent: eventToSend
			});

			const separator = url.includes('?') ? '&' : '?';
			const fullUrl = `${url}${separator}${params.toString()}`;

			console.log(fullUrl);

			try {
				const data = await this.fetchMiniPavi(fullUrl, sb);

				sb.style.backgroundColor = "#006200";
				this.handleApiResponse(container, data);

			} catch (error) {

				sb.style.backgroundColor = "#d65204";

				console.error(
					`Webmedia : impossible d'obtenir une réponse après ` +
					`${WEBMEDIA_MAX_RETRIES + 1} tentatives.`,
					error
				);

				// Ne pas perdre un événement START/STOP en cas de panne réseau.
				if (eventToSend && !this.lastEvent) {
					this.lastEvent = eventToSend;
				}

			} finally {
				this.isFetching = false;
			}

		}, WEBMEDIA_POLL_INTERVAL);
	}


	handleApiResponse(container, data) {

		var contentDiv = container.getElementsByClassName('mpwb-content');

		if (contentDiv.length != 1)
			return;

		contentDiv = contentDiv.item(0);

		var that = this;

		if (data.result === 'KO') {

			var sb = container.getElementsByClassName('mpwb-status');

			if (sb.length == 1) {
				sb = sb.item(0);
			}

			sb.style.backgroundColor = "#d65204";
			this.numKo++;

			this.stopYoutubePlayer(this.youtubePlayer);
			this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
			this.stopAudioPlayer(this.audioPlayer);
			this.stopVideoPlayer(this.videoPlayer);
			this.stopImgViewer(this.imgViewer);
			this.stopLinkButton(this.linkButton);
			this.closeButton(this.mpwmClose);

		} else if (data.result === 'OK') {

			this.numKo = 0;

			if (data.content === '1') {

				if (data.type === 'IMG') {

					this.stopYoutubePlayer(this.youtubePlayer);
					this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
					this.stopVideoPlayer(this.videoPlayer);
					this.stopAudioPlayer(this.audioPlayer);
					this.stopLinkButton(this.linkButton);

					this.imgViewer.src = data.infos;
					this.imgViewer.style.display = 'block';

					this.openButton(this.mpwmClose);

				} else if (data.type === 'SND') {

					this.stopYoutubePlayer(this.youtubePlayer);
					this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
					this.stopVideoPlayer(this.videoPlayer);
					this.stopImgViewer(this.imgViewer);
					this.stopLinkButton(this.linkButton);

					this.audioPlayer.src = data.infos;
					this.audioPlayer.style.display = 'block';

					this.audioPlayer.onended = function() {
						that.eventStopped();
					};

					this.audioPlayer.onplaying = function() {
						that.eventPlaying();
					};

					this.audioPlayer.play();

					this.openButton(this.mpwmClose);

				} else if (data.type === 'DM') {

					this.stopYoutubePlayer(this.youtubePlayer);
					this.stopAudioPlayer(this.audioPlayer);
					this.stopVideoPlayer(this.videoPlayer);
					this.stopImgViewer(this.imgViewer);
					this.stopLinkButton(this.linkButton);

					dailymotion.createPlayer("dmPlayerId", {
						video: `${data.infos}`
					}).then(
						(player) => this.setDMEvents(player)
					);

					this.dmPlayer.style.display = 'block';
					this.dmPlayerOuter.style.display = 'block';

					this.openButton(this.mpwmClose);

				} else if (data.type === 'YT') {

					if (this.YTready) {

						this.YTPlayer.loadVideoById(data.infos);
						this.YTPlayer.playVideo();

					} else {

						this.YTready = false;

						this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
						this.stopAudioPlayer(this.audioPlayer);
						this.stopVideoPlayer(this.videoPlayer);
						this.stopImgViewer(this.imgViewer);
						this.stopLinkButton(this.linkButton);

						this.youtubePlayer.style.display = 'block';

						this.openButton(this.mpwmClose);

						const youtubeUrl =
							`https://www.youtube.com/embed/${data.infos}?enablejsapi=1&rel=0&origin=` +
							encodeURIComponent(window.location.origin);

						this.youtubePlayer.innerHTML =
							`<iframe id="YTPlayer" class="responsive-ytiframe" src="${youtubeUrl}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;

						this.YTPlayer = new YT.Player('YTPlayer', {
							events: {
								'onReady': that.onYTPlayerReady.bind(this),
								'onStateChange': that.onYTStateChange.bind(this),
								'onError': that.eventStopped.bind(this)
							}
						});
					}

				} else if (data.type === 'VID') {

					this.stopYoutubePlayer(this.youtubePlayer);
					this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
					this.stopAudioPlayer(this.audioPlayer);
					this.stopImgViewer(this.imgViewer);
					this.stopLinkButton(this.linkButton);

					this.openButton(this.mpwmClose);

					this.videoPlayer.src = data.infos;
					this.videoPlayer.style.display = 'block';

					this.videoPlayer.onended = function() {
						that.eventStopped();
					};

					this.videoPlayer.onplaying = function() {
						that.eventPlaying();
					};

					this.videoPlayer.play();

				} else if (data.type === 'URL') {

					this.stopYoutubePlayer(this.youtubePlayer);
					this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
					this.stopAudioPlayer(this.audioPlayer);
					this.stopImgViewer(this.imgViewer);
					this.stopLinkButton(this.linkButton);
					this.stopVideoPlayer(this.videoPlayer);

					this.openButton(this.mpwmClose);

					this.linkButton.setAttribute('data-filename', data.infos);

					this.linkButton.innerHTML =
						"Cliquez pour aller vers<br/><b>" +
						data.infos +
						"</b>";

					this.linkButton.style.display = 'inline-block';
				}
			}
		}
	}


	eventStopped() {
		this.lastEvent = 'STOP';
		console.log("Arret lecteur");
	}


	eventPlaying() {
		this.lastEvent = 'START';
		console.log("Lecture");
	}


	onYTPlayerReady(event) {
		this.YTready = true;
		event.target.playVideo();
	}


	onYTStateChange(event, that) {
		if (event.data == 0)
			this.eventStopped();
		else if (event.data == 1)
			this.eventPlaying();
	}


	setDMEvents(player) {
		player.on(dailymotion.events.VIDEO_PLAY, this.DMEventPlay.bind(this));
		player.on(dailymotion.events.VIDEO_END, this.DMEventStopped.bind(this));
		this.DMPlayer = player;
	}


	DMEventPlay(event) {
		this.eventPlaying();
	}


	DMEventStopped(event) {
		this.stopDmPlayer(this.dmPlayer, this.dmPlayerOuter);
		this.eventStopped();
	}


	stopLinkButton(linkButton) {
		linkButton.style.display = 'none';
	}


	stopAudioPlayer(audioPlayer) {
		audioPlayer.pause();
		audioPlayer.currentTime = 0;
		audioPlayer.style.display = 'none';
	}


	stopImgViewer(imgViewer) {
		imgViewer.style.display = 'none';
	}


	stopVideoPlayer(videoPlayer) {
		videoPlayer.pause();
		videoPlayer.currentTime = 0;
		videoPlayer.style.display = 'none';
	}


	stopYoutubePlayer(youtubePlayer) {
		youtubePlayer.innerHTML = '';
		youtubePlayer.style.display = 'none';
		this.YTready = false;
	}


	stopDmPlayer(dmPlayer, dmPlayerOuter) {
		if (this.DMPlayer)
			this.DMPlayer.destroy();

		this.DMPlayer = null;

		dmPlayer.innerHTML = '';
		dmPlayer.style.display = 'none';
		dmPlayerOuter.style.display = 'none';

		this.closeButton(this.mpwmClose);
	}


	closeButton(button) {
		button.style.display = 'none';
	}


	openButton(button) {
		button.style.display = 'block';
	}
}