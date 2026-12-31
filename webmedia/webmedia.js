/**
 * @file webmedia.js
 * @author Jean-arthur SILVE <contact@minipavi.fr>
 * @version 1.3
 */

// !!! MODIFIER LA LIGNE 110 PUR L'ADAPTER A VOTRE INSTALLATION !!!

var YTPlayer;
let intervalId = null;
let isFetching = false;
let hasContentBeen1 = false;
let instructionsRemoved = false;
let lastEvent = '';
let YTready = false;

// Paramètres de résilience réseau
const WEBMEDIA_POLL_INTERVAL = 1000;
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

async function fetchMiniPavi(fullUrl) {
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


function callMiniPaviWM(pinValue) {

   	// Ligne à modifier en indiquant l'adresse de votre passerelle (et port) 
	
	const url = 'https://mapasserelleminipavi.com:XXXX?action=webmedia';	
   
	///////////////////////////////////////////////////////////////////////


    if (intervalId !== null) {
        clearInterval(intervalId);
    }

    intervalId = setInterval(async () => {

        if (isFetching) {
            return;
        }

        isFetching = true;

        const eventToSend = lastEvent;
        lastEvent = '';

        const params = new URLSearchParams({
            pin: pinValue,
            lastevent: eventToSend
        });

        const fullUrl = `${url}&${params.toString()}`;

        try {
            const data = await fetchMiniPavi(fullUrl);

            showLoader(false);

            console.log('Réponse JSON:', data);

            handleApiResponse(data);

        } catch (error) {

            showLoader(false);

            console.error(
                `Webmedia : impossible d'obtenir une réponse après ` +
                `${WEBMEDIA_MAX_RETRIES + 1} tentatives.`,
                error
            );

            // Ne pas perdre un événement START/STOP
            if (eventToSend && !lastEvent) {
                lastEvent = eventToSend;
            }

        } finally {
            isFetching = false;
        }

    }, WEBMEDIA_POLL_INTERVAL);
}


function handleApiResponse(data) {

    const pinForm = document.getElementById('pinForm');
    const errorElement = document.getElementById('error');
    const contentMessage = document.getElementById('contentMessage');
    const instructions = document.getElementById('instructions');
    const audioPlayer = document.getElementById('audioPlayer');
    const youtubePlayer = document.getElementById('youtubePlayer');
    const dmPlayer = document.getElementById('dmPlayer');
    const videoPlayer = document.getElementById('videoPlayer');
    const imgViewer = document.getElementById('imgViewer');
    const linkButton = document.getElementById('linkButton');
    const validateBtn = document.getElementById('validate-btn');

    validateBtn.style.display = 'none';

    if (data.result === 'KO') {

        errorElement.style.display = 'block';
        pinForm.style.display = 'flex';
        contentMessage.style.display = 'none';

        resetForm();

        clearInterval(intervalId);

        stopYoutubePlayer();
        stopDmPlayer();
        stopAudioPlayer();
        stopVideoPlayer();
        stopImgViewer();
        stopDownloadButton();

    } else if (data.result === 'OK') {

        errorElement.style.display = 'none';
        pinForm.style.display = 'none';

        if (!instructionsRemoved) {
            instructions.style.display = 'none';
            instructionsRemoved = true;
        }

        if (data.content === '1') {

            hasContentBeen1 = true;
            contentMessage.innerHTML = '';

            if (data.type === 'IMG') {

                stopYoutubePlayer();
                stopDmPlayer();
                stopVideoPlayer();
                stopAudioPlayer();
                stopDownloadButton();

                imgViewer.src = data.infos;
                imgViewer.style.display = 'block';

            } else if (data.type === 'SND') {

                stopYoutubePlayer();
                stopDmPlayer();
                stopVideoPlayer();
                stopImgViewer();
                stopDownloadButton();

                audioPlayer.src = data.infos;
                audioPlayer.style.display = 'block';

                audioPlayer.onended = function() {
                    eventStopped();
                };

                audioPlayer.onplaying = function() {
                    eventPlaying();
                };

                audioPlayer.play();

            } else if (data.type === 'URL') {

                stopYoutubePlayer();
                stopDmPlayer();
                stopVideoPlayer();
                stopImgViewer();
                stopAudioPlayer();

                linkButton.setAttribute('data-filename', data.infos);

                linkButton.innerHTML =
                    "Cliquez pour aller vers<br/><b>" +
                    data.infos +
                    "</b>";

                linkButton.style.display = 'inline-block';

            } else if (data.type === 'DM') {

                stopYoutubePlayer();
                stopAudioPlayer();
                stopVideoPlayer();
                stopImgViewer();
                stopDownloadButton();

                dailymotion.createPlayer("dmPlayer", {
                    video: `${data.infos}`
                }).then(
                    (player) => setDMEvents(player)
                );

            } else if (data.type === 'YT') {

                if (YTready) {

                    YTPlayer.loadVideoById(data.infos);
                    YTPlayer.playVideo();

                } else {

                    YTready = false;

                    stopDmPlayer();
                    stopAudioPlayer();
                    stopVideoPlayer();
                    stopImgViewer();
                    stopDownloadButton();

                    const youtubeUrl =
                        `https://www.youtube.com/embed/${data.infos}?enablejsapi=1&rel=0`;

                    youtubePlayer.innerHTML =
                        `<iframe id="YTPlayer" class="responsive-iframe" src="${youtubeUrl}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;

                    youtubePlayer.style.display = 'block';

                    YTPlayer = new YT.Player('YTPlayer', {
                        events: {
                            'onReady': onYTPlayerReady,
                            'onStateChange': onYTStateChange,
                            'onError': eventStopped
                        }
                    });
                }

            } else if (data.type === 'VID') {

                stopYoutubePlayer();
                stopDmPlayer();
                stopAudioPlayer();
                stopImgViewer();
                stopDownloadButton();

                videoPlayer.src = data.infos;
                videoPlayer.style.display = 'block';

                videoPlayer.onended = function() {
                    eventStopped();
                };

                videoPlayer.onplaying = function() {
                    eventPlaying();
                };

                videoPlayer.play();
            }

        } else if (data.content === '0' && !hasContentBeen1) {

            contentMessage.innerHTML =
                '<b>Laissez cette page ouverte !</b><br/>' +
                'Les contenus multimedia du service s\'afficheront ici.' +
                '<br/><img src="../images/pngegg.png" ' +
                'style="max-width: 100%;height: auto;display:block;"/>';

            hasContentBeen1 = true;
        }

        contentMessage.style.display = 'block';
    }
}


function eventStopped() {
    lastEvent = 'STOP';
    console.log("Arret lecteur");
}


function eventPlaying() {
    lastEvent = 'START';
    console.log("Lecture");
}


function onYTPlayerReady(event) {
    console.log('YT READY');
    YTready = true;
    event.target.playVideo();
}


function onYTStateChange(event) {

    if (event.data == 0)
        eventStopped();
    else if (event.data == 1)
        eventPlaying();
}


function setDMEvents(player) {
    player.on(dailymotion.events.VIDEO_PLAY, DMEventPlay);
    player.on(dailymotion.events.VIDEO_END, DMEventStopped);
}


function DMEventPlay(event) {
    eventPlaying();
}


function DMEventStopped(event) {
    stopDmPlayer();
    eventStopped();
}


function showLoader(show) {

    const loaderAnim = document.getElementById('loader');

    if (show)
        loaderAnim.style.display = 'grid';
    else
        loaderAnim.style.display = 'none';
}


function stopAudioPlayer() {

    const audioPlayer = document.getElementById('audioPlayer');

    audioPlayer.pause();
    audioPlayer.currentTime = 0;
    audioPlayer.style.display = 'none';
}


function stopImgViewer() {

    const imgViewer = document.getElementById('imgViewer');

    imgViewer.style.display = 'none';
}


function stopVideoPlayer() {

    const videoPlayer = document.getElementById('videoPlayer');

    videoPlayer.pause();
    videoPlayer.currentTime = 0;
    videoPlayer.style.display = 'none';
}


function stopYoutubePlayer() {

    const youtubePlayer = document.getElementById('youtubePlayer');

    youtubePlayer.innerHTML = '';
    youtubePlayer.style.display = 'none';

    YTready = false;
}


function stopDmPlayer() {

    const dmPlayer = document.getElementById('dmPlayer');

    dmPlayer.innerHTML = '';
    dmPlayer.style.display = 'none';
}


function stopDownloadButton() {

    const linkButton = document.getElementById('linkButton');

    linkButton.style.display = 'none';
}


function prefillPin(pin) {

    var pinInputs = document.querySelectorAll('.pin-input');

    for (let i = 0; i < 4; i++) {
        pinInputs[i].value = pin[i] || '';
    }
}


function validateForm() {

    const inputs = document.querySelectorAll('.pin-input');

    const pinValue = Array.from(inputs)
        .map(input => input.value)
        .join('');

    const validateBtn = document.getElementById('validate-btn');

    validateBtn.style.display = 'none';

    document.getElementById('pin').value = pinValue;

    showLoader(true);

    document.getElementById('error').style.display = 'none';

    callMiniPaviWM(pinValue);
}


function resetForm() {

    const inputs = document.querySelectorAll('.pin-input');

    inputs.forEach(input => input.value = '');

    inputs[0].focus();
}


document.addEventListener('DOMContentLoaded', function() {

    const audioPlayer = document.getElementById('audioPlayer');
    const youtubePlayer = document.getElementById('youtubePlayer');
    const videoPlayer = document.getElementById('videoPlayer');
    const imgViewer = document.getElementById('imgViewer');
    const linkButton = document.getElementById('linkButton');
    const validateBtn = document.getElementById('validate-btn');
    const inputs = document.querySelectorAll('.pin-input');

    videoPlayer.style.display = 'none';
    youtubePlayer.style.display = 'none';
    audioPlayer.style.display = 'none';
    linkButton.style.display = 'none';
    imgViewer.style.display = 'none';


    linkButton.addEventListener('click', function() {

        const fileUrl = this.getAttribute('data-filename');

        const a = document.createElement('a');

        a.href = fileUrl;
        a.target = '_blank';

        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    });


    inputs[0].focus();

    inputs.forEach((input, index) => {

        input.addEventListener('input', function() {

            if (/\D/.test(this.value)) {
                this.value = '';
                return;
            }

            validateBtn.style.display = 'none';

            if (this.value.length === this.maxLength) {

                const nextInput = inputs[index + 1];

                if (nextInput) {
                    nextInput.focus();
                } else {
                    validateForm();
                }
            }
        });


        input.addEventListener('keydown', function(event) {

            if (event.key === "Backspace" && input.value === '') {

                const prevInput = inputs[index - 1];

                if (prevInput) {
                    prevInput.focus();
                }
            }
        });
    });
});